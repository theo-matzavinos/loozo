// Query and mutation calls from the generated client: each settles once, whatever the HTTP chain
// does, and releases what it holds (SPEC §Generated client "Calls").
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HttpClient,
  HttpErrorResponse,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
} from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID, PendingTasks, createEnvironmentInjector } from "@angular/core";
import { authoredRouteOf, defineDestination, routeMetadata } from "@loozo/angular-router/_core";
import {
  EMPTY,
  EmptyError,
  Observable,
  Subject,
  concat,
  config as rxjsConfig,
  finalize,
  of,
  takeUntil,
  throwError,
} from "rxjs";
import { RpcRedirect } from "../dist/index.js";
import { clientRoute } from "../dist/client-route.js";
import { REDIRECT_TRANSLATOR } from "../dist/redirect-translation.js";

const kinds = [
  { kind: "query", name: "read", url: "/_rpc/items/read" },
  { kind: "mutation", name: "save", url: "/_rpc/items/save" },
];

// A route copy's `remote.items`, as generated code builds it, over Angular's HTTP testing backend.
function client({ interceptors = [], translate } = {}) {
  const providers = [
    provideHttpClient(withNoXsrfProtection(), withInterceptors(interceptors)),
    provideHttpClientTesting(),
    { provide: PLATFORM_ID, useValue: "browser" },
    // HttpTestingController's requests never settle on their own; this injector has no app.
    { provide: PendingTasks, useValue: { add: () => assert.fail("Unexpected stability task") } },
  ];

  if (translate) {
    providers.push({ provide: REDIRECT_TRANSLATOR, useValue: translate });
  }

  const injector = createEnvironmentInjector(providers);
  const destination = defineDestination("items", {}, { id: "items" });
  const copy = authoredRouteOf()(clientRoute, destination, undefined, {
    remote: {
      items: {
        methods: kinds.map(({ kind, name }) => ({ name, input: true, kind, errors: [] })),
      },
    },
  });
  const { runtime, chain } = routeMetadata(copy).extension;
  const route = runtime.handle(chain, injector);

  return {
    items: route.remote.items,
    httpClient: injector.get(HttpClient),
    http: injector.get(HttpTestingController),
    destroy: () => injector.destroy(),
  };
}

// How `promise` settled within a few event-loop turns, or that it hasn't.
function settlement(promise) {
  return Promise.race([
    promise.then(
      (value) => ({ value }),
      (error) => ({ error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ pending: true }), 20)),
  ]);
}

// An abort signal that counts its abort listeners.
function countedSignal() {
  const controller = new AbortController();
  const listeners = { added: 0, removed: 0 };
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);

  controller.signal.addEventListener = (...args) => {
    listeners.added += 1;
    add(...args);
  };
  controller.signal.removeEventListener = (...args) => {
    listeners.removed += 1;
    remove(...args);
  };

  return { controller, listeners };
}

function isAbort(error) {
  return error instanceof DOMException && error.name === "AbortError";
}

// An interceptor whose teardown throws when the call releases it.
function throwingTeardown(request, next) {
  return new Observable((subscriber) => {
    const inner = next(request).subscribe(subscriber);

    return () => {
      inner.unsubscribe();
      throw new Error("teardown failed");
    };
  });
}

// Runs `body` with console.error captured, and returns its lines.
async function errorLogs(body) {
  const logs = [];
  const previous = console.error;

  console.error = (...args) => logs.push(args.map(String).join(" "));

  try {
    await body();
  } finally {
    console.error = previous;
  }

  return logs.filter((line) => line.includes("teardown failed"));
}

// A plain-object Proxy passes the strict JSON walk; its descriptor trap runs mid-encoding.
function trapped(trap) {
  return new Proxy({ id: "a" }, { getOwnPropertyDescriptor: trap });
}

for (const { kind, name, url } of kinds) {
  test(`${kind}: an interceptor that ends the request in flight without a response, as on sign-out, rejects with EmptyError, cancels it and releases the abort listener`, async () => {
    const signOut = new Subject();
    const { items, http, destroy } = client({
      interceptors: [(request, next) => next(request).pipe(takeUntil(signOut))],
    });
    const { controller, listeners } = countedSignal();
    const called = items[name]({ id: "a" }, { signal: controller.signal });
    const request = http.expectOne(url);

    signOut.next();

    const ended = await settlement(called);

    assert.ok(ended.error instanceof EmptyError, JSON.stringify(ended));
    assert.equal(request.cancelled, true);
    assert.deepEqual(listeners, { added: 1, removed: 1 });
    http.verify();
    destroy();
  });

  test(`${kind}: an abort wins over the completion its own earlier listener causes, as an interceptor's takeUntil on the signal does`, async () => {
    const signOut = new Subject();
    const { items, http, destroy } = client({
      interceptors: [(request, next) => next(request).pipe(takeUntil(signOut))],
    });
    const controller = new AbortController();

    // The caller's listener, added before the call's own.
    controller.signal.addEventListener("abort", () => signOut.next());

    const called = items[name]({ id: "a" }, { signal: controller.signal });
    const request = http.expectOne(url);

    controller.abort();

    const ended = await settlement(called);

    assert.ok(isAbort(ended.error), String(ended.error ?? JSON.stringify(ended)));
    assert.equal(request.cancelled, true);
    http.verify();
    destroy();
  });

  test(`${kind}: an interceptor that answers with nothing rejects with EmptyError and releases the abort listener`, async () => {
    const { items, http, destroy } = client({ interceptors: [() => EMPTY] });
    const { controller, listeners } = countedSignal();
    const ended = await settlement(items[name]({ id: "a" }, { signal: controller.signal }));

    assert.ok(ended.error instanceof EmptyError, JSON.stringify(ended));
    assert.deepEqual(listeners, { added: 1, removed: 1 });
    http.verify();
    destroy();
  });

  for (const { ending, interceptor } of [
    { ending: "nothing", interceptor: () => EMPTY },
    {
      ending: "an error",
      interceptor: () => throwError(() => new HttpErrorResponse({ status: 500, error: null })),
    },
  ]) {
    test(`${kind}: an interceptor that synchronously answers with ${ending} leaves RxJS no late notification beyond HttpClient's own`, async () => {
      const previous = rxjsConfig.onStoppedNotification;

      // The late notifications RxJS reports, on a timer, while `run` subscribes.
      async function lateDuring(run) {
        const late = [];

        rxjsConfig.onStoppedNotification = (notification) => late.push(notification.kind);
        await run();
        await new Promise((resolve) => setTimeout(resolve, 10));

        return late;
      }

      try {
        const { items, httpClient, http, destroy } = client({ interceptors: [interceptor] });
        const own = await lateDuring(() => {
          httpClient.post(url, {}).subscribe({ error: () => {} });
        });
        let ended;
        const launch = await lateDuring(async () => {
          ended = await settlement(items[name]({ id: "a" }));
        });

        assert.ok("error" in ended, JSON.stringify(ended));
        assert.deepEqual(launch, own);
        http.verify();
        destroy();
      } finally {
        rxjsConfig.onStoppedNotification = previous;
      }
    });
  }

  test(`${kind}: a cache-first interceptor's response settles the call before the chain reaches the backend`, async () => {
    const cached = new HttpResponse({ body: { cached: name }, status: 200 });
    // The cached response, then the network.
    const cacheFirst = (request, next) => concat(of(cached), next(request));
    const { items, http, destroy } = client({ interceptors: [cacheFirst] });
    const called = items[name]({ id: "a" });

    http.expectNone(() => true);
    assert.deepEqual(await settlement(called), { value: { cached: name } });
    http.expectNone(() => true);
    destroy();
  });

  test(`${kind}: an abort raised while the input is encoded wins when encoding then succeeds, and sends nothing`, async () => {
    const { items, http, destroy } = client();
    const controller = new AbortController();
    const input = trapped((target, key) => {
      controller.abort();

      return Reflect.getOwnPropertyDescriptor(target, key);
    });
    const called = items[name](input, { signal: controller.signal });

    http.expectNone(() => true);

    const ended = await settlement(called);

    assert.ok(isAbort(ended.error), String(ended.error ?? JSON.stringify(ended)));
    destroy();
  });

  test(`${kind}: an abort raised while the input is encoded wins when encoding then throws, and sends nothing`, async () => {
    const { items, http, destroy } = client();
    const controller = new AbortController();
    const input = trapped(() => {
      controller.abort();

      throw new TypeError("revoked");
    });
    const called = items[name](input, { signal: controller.signal });

    http.expectNone(() => true);

    const ended = await settlement(called);

    assert.ok(isAbort(ended.error), String(ended.error ?? JSON.stringify(ended)));
    destroy();
  });

  test(`${kind}: an encoding failure without an abort rejects with that failure`, async () => {
    const { items, http, destroy } = client();
    const failure = new TypeError("revoked");
    const input = trapped(() => {
      throw failure;
    });
    const ended = await settlement(items[name](input, { signal: new AbortController().signal }));

    assert.equal(ended.error, failure, String(ended.error ?? JSON.stringify(ended)));
    http.expectNone(() => true);
    destroy();
  });

  test(`${kind}: an abort rejects with AbortError even when an interceptor's teardown throws on release`, async () => {
    const { items, http, destroy } = client({ interceptors: [throwingTeardown] });
    const controller = new AbortController();
    let ended;
    const logged = await errorLogs(async () => {
      const called = items[name]({ id: "a" }, { signal: controller.signal });

      http.expectOne(url);
      controller.abort();
      ended = await settlement(called);
    });

    assert.ok(isAbort(ended.error), JSON.stringify(ended));
    assert.equal(logged.length, 1, logged.join("\n"));
    http.verify();
    destroy();
  });

  test(`${kind}: a response resolves the call even when an interceptor's teardown throws on release`, async () => {
    const { items, http, destroy } = client({ interceptors: [throwingTeardown] });
    let ended;
    const logged = await errorLogs(async () => {
      const called = items[name]({ id: "a" });

      http.expectOne(url).flush({ ok: name });
      ended = await settlement(called);
    });

    assert.deepEqual(ended, { value: { ok: name } });
    assert.equal(logged.length, 1, logged.join("\n"));
    http.verify();
    destroy();
  });

  test(`${kind}: a received error releases the HTTP chain before it's recognized, and rejects even when an interceptor's teardown throws`, async () => {
    const order = [];
    // An interceptor whose teardown records when it runs, then throws.
    const recordingTeardown = (request, next) =>
      new Observable((subscriber) => {
        const inner = next(request).subscribe(subscriber);

        return () => {
          inner.unsubscribe();
          order.push("teardown");
          throw new Error("teardown failed");
        };
      });
    const { items, http, destroy } = client({
      interceptors: [recordingTeardown],
      translate: (to) => {
        order.push("translate");

        return to;
      },
    });
    let ended;
    const logged = await errorLogs(async () => {
      const called = items[name]({ id: "a" });

      http
        .expectOne(url)
        .flush(
          { redirect: { to: "/items", words: [0] } },
          { status: 303, statusText: "See Other" },
        );
      ended = await settlement(called);
    });

    assert.ok(ended.error instanceof RpcRedirect, String(ended.error ?? JSON.stringify(ended)));
    assert.deepEqual(order, ["teardown", "translate"]);
    assert.equal(logged.length, 1, logged.join("\n"));
    http.verify();
    destroy();
  });

  test(`${kind}: an abort raised while a received redirect is translated doesn't replace it`, async () => {
    const controller = new AbortController();
    const { items, http, destroy } = client({
      translate: (to) => {
        controller.abort();

        return to;
      },
    });
    const called = items[name]({ id: "a" }, { signal: controller.signal });

    http
      .expectOne(url)
      .flush({ redirect: { to: "/items", words: [0] } }, { status: 303, statusText: "See Other" });

    const ended = await settlement(called);

    assert.ok(ended.error instanceof RpcRedirect, String(ended.error ?? JSON.stringify(ended)));
    assert.equal(ended.error.to, "/items");
    http.verify();
    destroy();
  });

  for (const ending of ["response", "abort"]) {
    test(`${kind}: an interceptor's cleanup runs before the caller resumes after ${ending === "response" ? "a response" : "an abort"}`, async () => {
      const events = [];
      // An interceptor that clears its own state a microtask after the request ends.
      const cleanup = (request, next) =>
        next(request).pipe(finalize(() => queueMicrotask(() => events.push("cleaned"))));
      const { items, http, destroy } = client({ interceptors: [cleanup] });
      const controller = new AbortController();
      const resumed = items[name]({ id: "a" }, { signal: controller.signal }).then(
        () => events.push("resumed"),
        () => events.push("resumed"),
      );
      const request = http.expectOne(url);

      if (ending === "response") {
        request.flush({ ok: name });
      } else {
        controller.abort();
      }

      await resumed;
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.deepEqual(events, ["cleaned", "resumed"]);
      http.verify();
      destroy();
    });
  }

  test(`${kind}: a redirect whose translation throws rejects the call with the translation's error`, async () => {
    const failure = new URIError("untranslatable");
    const { items, http, destroy } = client({
      translate: () => {
        throw failure;
      },
    });
    const called = items[name]({ id: "a" });

    http
      .expectOne(url)
      .flush({ redirect: { to: "/items", words: [0] } }, { status: 303, statusText: "See Other" });

    const ended = await settlement(called);

    assert.equal(ended.error, failure, JSON.stringify(ended));
    http.verify();
    destroy();
  });
}
