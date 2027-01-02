import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DOCUMENT,
  createEnvironmentInjector,
  runInInjectionContext,
  REQUEST,
  REQUEST_CONTEXT,
} from "@angular/core";
import {
  HttpBackend,
  FetchBackend,
  HttpClient,
  HttpRequest,
  HttpParams,
  HttpContext,
  HttpResponse,
  HttpErrorResponse,
} from "@angular/common/http";
import { Observable, firstValueFrom } from "rxjs";
import { createRequestScope, handleRpc, runProcedure } from "../dist/server/generated.js";
import { provideRenderingBackend } from "../dist/server/backend.js";
import { bound } from "./fixtures/application.mjs";
import { injectClient, RPC_CALL } from "../dist/remote-client.js";
import { RpcError, recognizedError, frameworkFailures } from "../dist/client.js";

const id = "test";
const path = `/_rpc/${id}/read`;

function namespaces(build) {
  return { [id]: { build } };
}

const context = async ({ request }) => ({
  request,
  user: request.headers.get("cookie"),
});
const application = { id: "launch-runtime-test-app", context };
const request = new Request("http://127.0.0.1/todos", { headers: { cookie: "alice" } });

test("RpcError defaults omitted and undefined fields and requires a declared message", () => {
  for (const failure of [
    { code: "FORBIDDEN" },
    { code: "FORBIDDEN", data: undefined, message: undefined },
  ]) {
    const error = new RpcError(403, failure);
    assert.equal(error.data, null);
    assert.equal(error.message, frameworkFailures.FORBIDDEN.message);
  }

  assert.throws(() => new RpcError(404, { code: "MISSING" }), TypeError);
});

test("a result or a stage failure that isn't strict JSON answers INTERNAL over HTTP and direct dispatch, and is logged", async () => {
  const sparse = [];

  sparse[1] = 1;

  const values = [
    new Date(),
    NaN,
    Infinity,
    undefined,
    () => 1,
    sparse,
    { value: undefined },
    { private: "detail", date: new Date() },
  ];
  const logs = [];
  const previous = console.error;

  console.error = (...args) => logs.push(args);

  try {
    for (const value of values) {
      const routes = namespaces(({ query }) => ({ read: query({ handler: () => value }) }));
      const scope = createRequestScope(application, request);
      const direct = await runProcedure(
        path,
        { input: null },
        scope,
        bound(application, routes),
        scope.request,
      );
      const http = await handleRpc(
        bound(application, routes),
        new Request(`http://127.0.0.1${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://127.0.0.1" },
          body: '{"input":null}',
        }),
        { allowedHosts: ["127.0.0.1"] },
      );

      assert.equal(direct.status, 500);
      assert.deepEqual(await http.json(), direct.body);
      assert.equal(http.headers.get("x-content-type-options"), "nosniff");
      assert.equal(JSON.stringify(direct.body).includes("detail"), false);
    }

    assert.equal(logs.length, values.length * 2);

    const failure = await handleRpc(
      bound(
        {
          id: application.id,
          context: () => {
            throw new Error("hidden context");
          },
        },
        namespaces(({ query }) => ({ read: query({ handler: () => 1 }) })),
      ),
      new Request(`http://test${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://test" },
        body: '{"input":null}',
      }),
      { allowedHosts: ["test"] },
    );

    assert.equal(failure.status, 500);
    assert.equal(JSON.stringify(await failure.json()).includes("hidden"), false);
    assert.equal(logs.length, values.length * 2 + 1);
  } finally {
    console.error = previous;
  }
});

test("the rendering backend dispatches an exact RPC request directly and refuses any other", async () => {
  const app = bound(
    application,
    namespaces(({ query }) => ({ read: query({ handler: ({ context }) => context.user }) })),
  );
  const scope = createRequestScope(app, request);
  let fallbackCalls = 0;
  const parent = createEnvironmentInjector([]);
  const injector = createEnvironmentInjector(
    [
      { provide: REQUEST_CONTEXT, useValue: scope },
      { provide: REQUEST, useValue: scope.request },
      { provide: DOCUMENT, useValue: { location: { href: scope.request.url } } },
      {
        provide: FetchBackend,
        useValue: {
          handle: () => {
            fallbackCalls += 1;

            return new Observable((sub) => {
              sub.next(new HttpResponse({ body: "external" }));
              sub.complete();
            });
          },
        },
      },
      provideRenderingBackend(app),
    ],
    parent,
  );
  const backend = injector.get(HttpBackend);
  const valid = new HttpRequest("POST", path, { input: null });

  assert.equal((await firstValueFrom(backend.handle(valid))).body, "alice");
  assert.equal(fallbackCalls, 0);

  for (const changed of [
    valid.clone({
      url: "http://elsewhere.test" + path,
      context: new HttpContext().set(RPC_CALL, true),
    }),
    valid.clone({ method: "GET" }),
    valid.clone({ setHeaders: { "content-type": "application/json-fake" } }),
    valid.clone({ setHeaders: { authorization: "Bearer x" } }),
    valid.clone({ setHeaders: { cookie: "bob" } }),
    valid.clone({ withCredentials: true }),
    valid.clone({ credentials: "include" }),
    valid.clone({ credentials: "same-origin" }),
    valid.clone({ credentials: "omit" }),
    valid.clone({ url: path + "?input=x" }),
    valid.clone({ params: new HttpParams().set("extra", "1") }),
    valid.clone({ setParams: { extra: "1" }, context: new HttpContext().set(RPC_CALL, true) }),
    valid.clone({ body: "bad JSON" }),
    valid.clone({ url: "/ordinary", context: new HttpContext().set(RPC_CALL, true) }),
  ]) {
    await assert.rejects(
      firstValueFrom(backend.handle(changed)),
      (error) => error instanceof HttpErrorResponse && error.status === 400,
    );
  }

  assert.equal(fallbackCalls, 0);
  assert.equal(
    (await firstValueFrom(backend.handle(new HttpRequest("GET", "/ordinary")))).body,
    "external",
  );
  assert.equal(fallbackCalls, 1);

  assert.equal(
    (
      await firstValueFrom(
        backend.handle(
          valid.clone({ setHeaders: { "content-type": "Application/JSON; charset=utf-8" } }),
        ),
      )
    ).body,
    "alice",
  );
  injector.destroy();
  parent.destroy();
});

test("constructor/toString namespaces and own procedures work through native HttpClient and shared dispatch", async () => {
  const scope = createRequestScope(application, request);

  for (const namespace of ["constructor", "toString"]) {
    const routes = {
      [namespace]: {
        build: ({ query }) => ({
          constructor: query({ handler: () => `${namespace}.constructor` }),
          toString: query({ handler: () => `${namespace}.toString` }),
        }),
      },
    };
    const http = new HttpClient({
      handle: (request) =>
        new Observable((subscriber) => {
          void runProcedure(
            request.url,
            request.body,
            scope,
            bound(application, routes),
            scope.request,
          ).then((reply) => {
            if (reply.status >= 400) {
              subscriber.error(
                new HttpErrorResponse({
                  status: reply.status,
                  error: reply.body,
                  url: request.urlWithParams,
                }),
              );

              return;
            }

            subscriber.next(
              new HttpResponse({
                status: reply.status,
                body: reply.body,
                url: request.urlWithParams,
              }),
            );
            subscriber.complete();
          });
        }),
    });
    const parent = createEnvironmentInjector([]);
    const injector = createEnvironmentInjector([{ provide: HttpClient, useValue: http }], parent);

    try {
      const client = runInInjectionContext(injector, () =>
        injectClient({
          [namespace]: {
            methods: [
              { name: "constructor", input: false, kind: "query", errors: [] },
              { name: "toString", input: false, kind: "query", errors: [] },
            ],
          },
        }),
      );

      assert.equal(Object.getPrototypeOf(client), null);
      assert.equal(Object.hasOwn(client, namespace), true);
      assert.equal(Object.getPrototypeOf(client[namespace]), null);

      for (const method of ["constructor", "toString"]) {
        assert.equal(
          Object.hasOwn(bound(application, routes).namespaces[namespace].procedures, method),
          true,
        );
        assert.equal(Object.hasOwn(client[namespace], method), true);
        assert.equal(client[namespace][method].kind, "query");
        assert.equal(await client[namespace][method](), `${namespace}.${method}`);
      }
    } finally {
      injector.destroy();
      parent.destroy();
    }
  }
});

test("only an exact framework frame is recognized, and aborting a call unsubscribes from HttpClient", async () => {
  let unsubscribed = 0;
  const parent = createEnvironmentInjector([]);
  const injector = createEnvironmentInjector(
    [
      {
        provide: HttpClient,
        useValue: new HttpClient({
          handle: () =>
            new Observable(() => () => {
              unsubscribed += 1;
            }),
        }),
      },
    ],
    parent,
  );
  const client = runInInjectionContext(injector, () =>
    injectClient({
      test: { methods: [{ name: "read", input: false, kind: "query", errors: [] }] },
    }),
  );
  const controller = new AbortController();
  const pending = client.test.read({ signal: controller.signal });

  controller.abort();
  await assert.rejects(pending, (error) => error.name === "AbortError");
  assert.equal(unsubscribed, 1);

  const preAborted = new AbortController();

  preAborted.abort();
  await assert.rejects(
    client.test.read({ signal: preAborted.signal }),
    (error) => error.name === "AbortError",
  );
  assert.equal(unsubscribed, 1);
  assert.equal(client.test.read.kind, "query");

  for (const [code, frame] of Object.entries(frameworkFailures)) {
    let data = null;
    let otherData = { issues: [] };

    if (code === "INVALID_INPUT") {
      data = { issues: [{ path: ["title"], message: "Title required" }] };
      otherData = null;
    }

    const error = { code, message: frame.message, data };
    // A declared error can't reuse a framework code, whatever its status and message.
    const declared = [{ code, status: 0, message: frame.message }];

    assert.deepEqual(recognizedError({ error }, frame.status, declared), error);
    for (const [spoofed, status] of [
      [{ ...error, message: "spoof" }, frame.status],
      [{ ...error, data: { secret: true } }, frame.status],
      [{ ...error, data: otherData }, frame.status],
      [error, 0],
    ]) {
      assert.equal(recognizedError({ error: spoofed }, status, declared), undefined);
    }
    assert.equal(client.test.read.isError(new RpcError(frame.status, { code })), false);
  }

  assert.equal(client.test.read.isError(new Error("network")), false);
  injector.destroy();
  parent.destroy();
});
