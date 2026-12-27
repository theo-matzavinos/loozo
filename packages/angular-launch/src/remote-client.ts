import { isPlatformServer } from "@angular/common";
import { inject, PLATFORM_ID, REQUEST } from "@angular/core";
import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from "@angular/common/http";
import { EmptyError, Subject, takeUntil, type Subscription } from "rxjs";
import { openChannel, type Channel } from "./channel.js";
import {
  RpcError,
  recognizedError,
  type CallOptions,
  type ChannelCallOptions,
  type ErrorMetadata,
  type FileCallOptions,
  type StreamCallOptions,
} from "./client.js";
import { connect, type Opener } from "./connect.js";
import { callFile, fileUrl, type FileCall } from "./file-call.js";
import {
  fileMetadata,
  nativeFile,
  serializeJson,
  type FileMetadata,
  type FilePath,
} from "./json.js";
import { recognizedOutcome } from "./outcomes.js";
import { REDIRECT_TRANSLATOR, type TranslateRedirect } from "./redirect-translation.js";
import { openStream } from "./stream.js";

export const RPC_CALL = new HttpContextToken(() => false);

export interface ClientMethod {
  readonly name: string;
  readonly input: boolean;
  readonly kind: "query" | "mutation" | "stream" | "channel" | "file";
  readonly errors: readonly ErrorMetadata[];
}

const errorOwners = new WeakMap<object, { group: string; method: string }>();

/**
 * A mutation's request body: the JSON envelope `{ input }` as for any call, or, when the
 * input holds files, a multipart form: an `envelope` part `{ input, files }`, each file's
 * place `null` in `input` and its path (relative to `input`) and metadata in `files`, then
 * one `file` part per file, in walk order. The part's own file name is a constant, since
 * hosts rewrite or refuse some names; the envelope carries the real one. Each part is a base
 * `File` cut from the native bytes with the native metadata ({@link nativeFile}), so no
 * getter the caller's `File` defines runs while `FormData` builds it.
 */
function mutationBody(input: unknown): unknown {
  const parts: File[] = [];
  const files: (FileMetadata & { readonly path: FilePath })[] = [];
  const envelope = serializeJson(
    { input },
    {
      file(file, path) {
        const metadata = fileMetadata(file);

        parts.push(nativeFile(file, { ...metadata, name: "blob" }));
        // The walk starts at the envelope: drop its "input" segment.
        files.push({ path: path.slice(1), ...metadata });

        return null;
      },
    },
  );

  const parsed: { input: unknown } = JSON.parse(envelope);

  if (files.length === 0) {
    return parsed;
  }

  const form = new FormData();

  form.append("envelope", serializeJson({ input: parsed.input, files }));

  for (const part of parts) {
    form.append("file", part, "blob");
  }

  return form;
}

/**
 * What an error from `HttpClient` rejects the call with: a frame or an outcome it recognizes,
 * or the error itself.
 */
function failureOf(
  error: unknown,
  group: string,
  method: ClientMethod,
  translate: TranslateRedirect | undefined,
): unknown {
  if (!(error instanceof HttpErrorResponse)) {
    return error;
  }

  const frame = recognizedError(error.error, error.status, method.errors);

  if (frame) {
    const converted = new RpcError(frame.code, error.status, frame.data, frame.message);

    errorOwners.set(converted, { group, method: method.name });

    return converted;
  }

  return recognizedOutcome(error.error, error.status, translate) ?? error;
}

/**
 * Sends a query or mutation through `HttpClient`.
 *
 * @remarks
 * The promise settles once. Until a response or an error reaches Launch, an abort wins with
 * `AbortError`, raised before the request is sent, while the input is encoded or while it's in
 * flight; a response or an error that reaches Launch first decides the call, even one an
 * interceptor produces from an abort listener the caller added before calling. A completion
 * without a response that reaches Launch rejects with rxjs's `EmptyError`. If an interceptor's
 * teardown throws and keeps `HttpClient` from delivering that completion, only the signal ends
 * the call. The HTTP chain is released before the caller resumes.
 */
function call(
  http: HttpClient,
  group: string,
  method: ClientMethod,
  input: unknown,
  translate: TranslateRedirect | undefined,
  { signal, transferCache = true }: CallOptions = {},
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let subscription: Subscription | undefined;
    let settled = false;
    let released = false;
    // Whether the HTTP chain has ended on its own, with an error or a completion: RxJS then
    // unwinds it, and stopping it again would hand RxJS a late notification.
    let ended = false;
    // Ends the HTTP chain from inside it, before `subscribe()` has returned the subscription: when
    // an interceptor emits a cached response, or an abort fires, while it runs. A cache-first
    // interceptor's `concat` then never subscribes to the backend.
    const stop = new Subject<void>();

    // An interceptor's teardown that throws can't change how the call settles: an error that
    // reaches Launch is only logged, and RxJS drops some on its own, such as one thrown while an
    // interceptor's synchronous response is still being subscribed.
    function teardownFailed(error: unknown): void {
      console.error("Launch call's HTTP teardown failed", error);
    }

    // Releases the HTTP chain, once, whether or not `subscribe()` has returned yet. Every
    // terminal path calls it before RxJS would, so RxJS's own release afterwards finds it closed.
    function release(): void {
      if (released) {
        return;
      }

      released = true;

      // Once `subscribe()` has returned, releasing its subscription ends everything, the stop
      // signal included.
      if (subscription !== undefined) {
        try {
          subscription.unsubscribe();
        } catch (error) {
          teardownFailed(error);
        }

        return;
      }

      if (ended) {
        return;
      }

      // Still inside `subscribe()`: the chain stops itself. RxJS drops a teardown error raised
      // on this path, since the subscriber it would report to has already completed.
      try {
        stop.next();
      } catch (error) {
        teardownFailed(error);
      }
    }

    function settle(outcome: { readonly value: unknown } | { readonly error: unknown }): void {
      if (settled) {
        return;
      }

      settled = true;
      signal?.removeEventListener("abort", abort);
      // Released before the caller resumes, as interceptors expect: their cleanup, such as a
      // `finalize`, runs first. A teardown that throws is only logged, so the call still settles.
      release();

      if ("value" in outcome) {
        resolve(outcome.value);
      } else {
        reject(outcome.error);
      }
    }

    function abort(): void {
      settle({ error: new DOMException("RPC call aborted", "AbortError") });
    }

    if (signal?.aborted) {
      abort();

      return;
    }

    let body: unknown;

    // Encoding the input runs the caller's code (a Proxy's traps), which can abort the signal
    // and then throw: an abort raised before settlement wins either way. Only a mutation takes
    // files: elsewhere a `File` isn't strict JSON, a local TypeError.
    try {
      if (method.kind === "mutation") {
        body = mutationBody(input);
        transferCache = false;
      } else {
        body = JSON.parse(serializeJson({ input }));
      }
    } catch (error) {
      if (signal?.aborted) {
        abort();
      } else {
        settle({ error });
      }

      return;
    }

    if (signal?.aborted) {
      abort();

      return;
    }

    signal?.addEventListener("abort", abort, { once: true });

    const request = http
      .post<unknown>(`/_rpc/${group}/${method.name}`, body, {
        context: new HttpContext().set(RPC_CALL, true),
        transferCache,
      })
      .pipe(takeUntil(stop));

    // RxJS releases a subscription that ends while `subscribe` runs before handing it back, so a
    // throwing teardown that reaches Launch on that path surfaces here instead.
    try {
      subscription = request.subscribe({
        next(value) {
          settle({ value });
        },
        error(error: unknown) {
          ended = true;
          // The response is over and decides the outcome: an abort no longer wins, and the
          // chain's release is requested before the error is recognized.
          signal?.removeEventListener("abort", abort);
          release();

          // Recognizing an outcome runs the app's redirect translation, which can throw; RxJS
          // would only report that, so it settles the call instead.
          let failure: unknown;

          try {
            failure = failureOf(error, group, method, translate);
          } catch (thrown) {
            failure = thrown;
          }

          settle({ error: failure });
        },
        complete() {
          // Launch's own release completes the chain too; that isn't a missing response.
          if (released) {
            return;
          }

          ended = true;

          // An abort completes the chain first when one of the caller's own abort listeners, run
          // before Launch's, ends it, as an interceptor's `takeUntil` on that signal does: the
          // abort still wins.
          if (signal?.aborted) {
            abort();

            return;
          }

          settle({ error: new EmptyError() });
        },
      });
    } catch (error) {
      teardownFailed(error);
    }
  });
}

// Streams don't run during server rendering: iterating one fails at once with FORBIDDEN.
function refusedStream(error: RpcError<string, unknown>): AsyncIterator<never> {
  return { next: () => Promise.reject(error) };
}

function owner(group: string, method: ClientMethod) {
  return (error: RpcError<string, unknown>): RpcError<string, unknown> => {
    errorOwners.set(error, { group, method: method.name });

    return error;
  };
}

function stream(
  server: boolean,
  translate: TranslateRedirect | undefined,
  group: string,
  method: ClientMethod,
  input: unknown,
  options: StreamCallOptions = {},
  opened?: () => void,
): AsyncIterable<unknown> {
  const own = owner(group, method);

  // Each iteration is its own request, so iterating again reconnects.
  return {
    [Symbol.asyncIterator]: () => {
      if (server) {
        return refusedStream(own(new RpcError("FORBIDDEN", 403)));
      }

      return openStream(
        `/_rpc/${group}/${method.name}`,
        input,
        method.errors,
        own,
        options,
        opened,
        translate,
      );
    },
  };
}

// Channels don't run during server rendering either: they fail at once with FORBIDDEN.
function channel(
  server: boolean,
  translate: TranslateRedirect | undefined,
  group: string,
  method: ClientMethod,
  input: unknown,
  options: ChannelCallOptions = {},
  opened?: () => void,
): Channel<unknown, unknown> {
  const own = owner(group, method);
  let path = `/_rpc/${group}/${method.name}`;
  let refused: Error | undefined;

  if (server) {
    refused = own(new RpcError("FORBIDDEN", 403));
  } else {
    try {
      path += `?input=${encodeURIComponent(serializeJson(input))}`;
    } catch (error) {
      refused = error as Error;
    }
  }

  return openChannel(path, method.errors, own, options, opened, refused, translate);
}

export function injectClient(
  groups: Readonly<Record<string, { readonly methods: readonly ClientMethod[] }>>,
): unknown {
  const http = inject(HttpClient);
  let translate = inject(REDIRECT_TRANSLATOR, { optional: true }) ?? undefined;
  let server = false;

  // Only a redirect translation, streams, channels and files depend on the platform.
  if (
    translate ||
    Object.values(groups).some((group) =>
      group.methods.some(
        (method) => method.kind === "stream" || method.kind === "channel" || method.kind === "file",
      ),
    )
  ) {
    server = isPlatformServer(inject(PLATFORM_ID));
  }

  // On the server, only a live request's rendering translates, as the rendering backend tells
  // live from prerender. A prerendered page's calls run in this localized application, so
  // their redirects are already in its language.
  if (server && !(inject(REQUEST, { optional: true }) instanceof Request)) {
    translate = undefined;
  }

  const result: Record<string, Record<string, unknown>> = Object.create(null);

  for (const [namespace, group] of Object.entries(groups)) {
    const methods: Record<string, unknown> = Object.create(null);

    for (const method of group.methods) {
      let invoke: (...args: unknown[]) => unknown;
      let open: Opener | undefined;

      if (method.kind === "file") {
        const file: FileCall = {
          http,
          server,
          group: namespace,
          name: method.name,
          errors: method.errors,
          own: owner(namespace, method),
          context: () => new HttpContext().set(RPC_CALL, true),
          translate,
        };

        if (method.input) {
          invoke = (input, options) =>
            callFile(file, input, options as FileCallOptions | undefined);
          Object.assign(invoke, {
            url: (input: unknown) => fileUrl(namespace, method.name, input),
          });
        } else {
          invoke = (options) => callFile(file, null, options as FileCallOptions | undefined);
          Object.assign(invoke, { url: () => fileUrl(namespace, method.name, null) });
        }
      } else if (method.kind === "stream") {
        open = (input, signal, opened) =>
          stream(server, translate, namespace, method, input, { signal }, opened);

        if (method.input) {
          invoke = (input, options) =>
            stream(
              server,
              translate,
              namespace,
              method,
              input,
              options as StreamCallOptions | undefined,
            );
        } else {
          invoke = (options) =>
            stream(
              server,
              translate,
              namespace,
              method,
              null,
              options as StreamCallOptions | undefined,
            );
        }
      } else if (method.kind === "channel") {
        open = (input, signal, opened) =>
          channel(server, translate, namespace, method, input, { signal }, opened);

        if (method.input) {
          invoke = (input, options) =>
            channel(
              server,
              translate,
              namespace,
              method,
              input,
              options as ChannelCallOptions | undefined,
            );
        } else {
          invoke = (options) =>
            channel(
              server,
              translate,
              namespace,
              method,
              null,
              options as ChannelCallOptions | undefined,
            );
        }
      } else if (method.input) {
        invoke = (input, options) =>
          call(http, namespace, method, input, translate, options as CallOptions | undefined);
      } else {
        invoke = (options) =>
          call(http, namespace, method, null, translate, options as CallOptions | undefined);
      }

      if (open) {
        const opener = open;

        Object.assign(invoke, {
          connect: (options: Parameters<typeof connect>[1]) => connect(opener, options),
        });
      }

      methods[method.name] = Object.assign(invoke, {
        kind: method.kind,
        isError: (error: unknown): boolean => {
          if (typeof error !== "object" || error === null) {
            return false;
          }

          const owner = errorOwners.get(error);

          return owner?.group === namespace && owner.method === method.name;
        },
      });
    }

    result[namespace] = methods;
  }

  return result;
}
