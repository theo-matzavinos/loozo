import {
  HttpErrorResponse,
  type HttpClient,
  type HttpContext,
  type HttpResponse,
} from "@angular/common/http";
import { EmptyError, Subject, takeUntil, type Subscription } from "rxjs";
import { RpcError, recognizedError, type ErrorMetadata, type FileCallOptions } from "./client.js";
import { parseJson, serializeJson } from "./json.js";
import { recognizedOutcome } from "./outcomes.js";
import type { TranslateRedirect } from "./redirect-translation.js";

/**
 * A file procedure's URL for `input`.
 *
 * @param group - The procedure's namespace.
 * @param name - The procedure's name.
 * @param input - The input; `null` for a procedure without one.
 * @returns `/_rpc/<group>/<name>?input=<input's strict JSON, URL-encoded>`.
 * @throws TypeError when `input` isn't strict JSON.
 */
export function fileUrl(group: string, name: string, input: unknown): string {
  return `/_rpc/${group}/${name}?input=${encodeURIComponent(serializeJson(input))}`;
}

/** What one file call needs besides its input. */
export interface FileCall {
  readonly http: HttpClient;
  /** Whether the call runs on the server, where it's refused. */
  readonly server: boolean;
  readonly group: string;
  readonly name: string;
  readonly errors: readonly ErrorMetadata[];
  /** Records the procedure as the owner of an error it rejects with. */
  readonly own: (error: RpcError<string, unknown>) => RpcError<string, unknown>;
  /** Creates the `HttpContext` that marks one request as a generated call. */
  readonly context: () => HttpContext;
  readonly translate: TranslateRedirect | undefined;
}

// The `filename*` Launch writes last in a file response's `Content-Disposition`.
const encodedName = /;\s*filename\*=UTF-8''([^;]+)$/i;

/** The call's result: the body typed with the response's `Content-Type`, named when Launch named it. */
function fileResult(response: HttpResponse<Blob>): Blob {
  if (response.body === null) {
    throw new TypeError("Launch file response has no body");
  }

  const type = response.headers.get("content-type") ?? "";
  const name = encodedName.exec(response.headers.get("content-disposition") ?? "");

  if (name !== null) {
    return new File([response.body], decodeURIComponent(name[1]), { type });
  }

  return new Blob([response.body], { type });
}

/** What an error response's Blob body is: a frame or an outcome this call recognizes, or the error itself. */
async function failureOf(error: HttpErrorResponse, call: FileCall): Promise<unknown> {
  let payload: unknown;

  try {
    const text = await (error.error as Blob).text();

    payload = parseJson(text);
  } catch {
    return error;
  }

  const frame = recognizedError(payload, error.status, call.errors);

  if (frame) {
    return call.own(new RpcError(frame.code, error.status, frame.data, frame.message));
  }

  return recognizedOutcome(payload, error.status, call.translate) ?? error;
}

/**
 * Fetches a file procedure's response as a `Blob` through `HttpClient`.
 *
 * @remarks
 * On the server it rejects at once with the procedure's `FORBIDDEN` and sends nothing. The
 * promise settles once: until then an abort wins with `AbortError`, before the request is
 * sent, while it's in flight and while an error body is read. An observable that completes
 * without a response rejects with rxjs's `EmptyError`.
 *
 * @param call - The procedure and the client's dependencies.
 * @param input - The input; `null` for a procedure without one.
 * @param options - The call's abort signal.
 * @returns The file: a `File` when Launch named it, otherwise a `Blob`.
 */
export function callFile(
  call: FileCall,
  input: unknown,
  { signal }: FileCallOptions = {},
): Promise<Blob> {
  if (call.server) {
    return Promise.reject(call.own(new RpcError("FORBIDDEN", 403)));
  }

  return new Promise((resolve, reject) => {
    let subscription: Subscription | undefined;
    let settled = false;
    let released = false;
    // Ends the HTTP chain from inside it: `subscribe()` hasn't returned the subscription yet when
    // an interceptor emits a cached response, or an abort fires, while it runs, and stopping
    // here keeps the chain from going on to the backend.
    const stop = new Subject<void>();

    // An interceptor's teardown that throws can't change how the call settles, so its error is
    // only logged.
    function teardownFailed(error: unknown): void {
      console.error("Launch file call's HTTP teardown failed", error);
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

      // Still inside `subscribe()`: the chain stops itself. RxJS drops a teardown error raised
      // on this path, since the subscriber it would report to has already completed.
      try {
        stop.next();
      } catch (error) {
        teardownFailed(error);
      }
    }

    function settle(outcome: { readonly file: Blob } | { readonly error: unknown }): void {
      if (settled) {
        return;
      }

      settled = true;
      signal?.removeEventListener("abort", abort);

      if ("file" in outcome) {
        resolve(outcome.file);
      } else {
        reject(outcome.error);
      }

      release();
    }

    function abort(): void {
      settle({ error: new DOMException("RPC call aborted", "AbortError") });
    }

    if (signal?.aborted) {
      abort();

      return;
    }

    let url: string;

    // Encoding the input runs the caller's code (a Proxy's traps), which can abort the signal
    // and then throw: an abort raised before settlement wins either way.
    try {
      url = fileUrl(call.group, call.name, input);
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

    const request = call.http
      .get(url, {
        responseType: "blob",
        observe: "response",
        transferCache: false,
        context: call.context(),
      })
      .pipe(takeUntil(stop));

    // RxJS releases a subscription that ends while `subscribe` runs before handing it back, so a
    // throwing teardown surfaces here instead.
    try {
      subscription = request.subscribe({
        next(response) {
          let file: Blob;

          try {
            file = fileResult(response);
          } catch (error) {
            settle({ error });

            return;
          }

          settle({ file });
        },
        error(error: unknown) {
          const hasBlobBody = error instanceof HttpErrorResponse && error.error instanceof Blob;

          if (!hasBlobBody) {
            settle({ error });

            return;
          }

          // The response is over: release it now, through the guard, and keep the abort
          // listener while the body is decoded.
          release();
          void failureOf(error, call).then(
            (failure) => settle({ error: failure }),
            (failure: unknown) => settle({ error: failure }),
          );
        },
        complete() {
          // Launch's own release completes the chain too; that isn't a missing response.
          if (released) {
            return;
          }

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

    // An observable that settled while subscribing had no subscription to release yet.
    if (settled) {
      release();
    }
  });
}
