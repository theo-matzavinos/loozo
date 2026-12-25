import { runInInjectionContext, type Injector } from "@angular/core";
import {
  createRouteFactory,
  type ContributionRecord,
  type RouteFactory,
} from "@loozo/angular-router/_core";
import { launchQueries, type QueriesMethod } from "./launch-queries.js";
import { injectClient, type ClientMethod } from "./remote-client.js";
import { steps } from "./route.js";
import type { LaunchSpec } from "./route-spec.js";

type Namespaces = Record<string, { readonly methods: readonly ClientMethod[] }>;

// A route copy's own record holds generation's data, `{ remote: { [namespace]: { methods } } }`,
// never the authored builder, which only the server's authored routes hold.
function namespacesOf(chain: readonly ContributionRecord[]): Namespaces {
  const namespaces: Namespaces = Object.create(null);

  for (const record of chain) {
    const data = record.remote as Namespaces | undefined;

    if (data === undefined) {
      continue;
    }

    for (const [namespace, entry] of Object.entries(data)) {
      namespaces[namespace] = entry;
    }
  }

  return namespaces;
}

// The queries and mutations, which have TanStack factories; streams, channels and files don't.
function queryMethodsOf(namespaces: Namespaces): Record<string, Record<string, QueriesMethod>> {
  const result: Record<string, Record<string, QueriesMethod>> = Object.create(null);

  for (const [namespace, { methods }] of Object.entries(namespaces)) {
    const entries: Record<string, QueriesMethod> = Object.create(null);

    for (const { name, kind, input } of methods) {
      if (kind === "query" || kind === "mutation") {
        entries[name] = { kind, input };
      }
    }

    result[namespace] = entries;
  }

  return result;
}

function input(chain: readonly ContributionRecord[]): object {
  return { remote: injectClient(namespacesOf(chain)) };
}

// Lazy getters: a page may read `route.remote` first from an event or after an `await`, so
// each member is built on first read inside the handle creator's injection context.
function handle(chain: readonly ContributionRecord[], injector: Injector): object {
  let remote: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
  let queries: unknown;

  function client(): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
    remote ??= runInInjectionContext(
      injector,
      () => injectClient(namespacesOf(chain)) as Record<string, Record<string, unknown>>,
    );

    return remote;
  }

  return {
    get remote() {
      return client();
    },
    get queries() {
      if (queries === undefined) {
        const create = injector.get(launchQueries, null);

        if (create === null) {
          throw new Error(
            "route.queries requires provideLaunchQueries() from @loozo/angular-launch/tanstack-query in the application providers",
          );
        }

        const rpc = client();

        queries = runInInjectionContext(injector, () =>
          create(rpc, queryMethodsOf(namespacesOf(chain))),
        );
      }

      return queries;
    },
  };
}

// Only Angular route copies build callback inputs and injected handles.
export const clientRoute: RouteFactory<LaunchSpec> = createRouteFactory<LaunchSpec>({
  steps,
  input,
  handle,
});
