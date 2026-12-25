import { provideHttpClient } from "@angular/common/http";
import { provideClientHydration } from "@angular/platform-browser";
import { provideRouter, withNavigationErrorHandler } from "@angular/router";
import type { ApplicationConfig } from "@angular/core";
import { rpcNavigationErrors, searchCookies } from "@loozo/angular-launch/angular";
import { createUrl } from "@loozo/angular-router";
import { provideLaunchQueries } from "@loozo/angular-launch/tanstack-query";
import { MutationCache, provideTanStackQuery, QueryClient } from "@tanstack/angular-query";
import { provideSearchStorage, routes } from "../generated/routes.generated";
import { destination as notFound } from "./routes/not-found/destination.generated";

export const config: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideClientHydration(),
    provideRouter(
      routes,
      withNavigationErrorHandler(rpcNavigationErrors({ notFound: createUrl(notFound, {}) })),
    ),
    // Remembered search keys in cookies, so the server renders them too.
    provideSearchStorage(searchCookies()),
    provideTanStackQuery(() => {
      // Writes whose onSettled has run: their server call is done.
      const settled = new WeakSet<object>();

      return new QueryClient({
        mutationCache: new MutationCache({
          // After a write, succeeded or not, read every Launch query on screen again, once no
          // other write is still on its way, so a read can't replace a later write's
          // optimistic data. Returning the promise keeps the write pending until the read.
          onSettled: (_data, _error, _input, _result, mutation, { client }) => {
            settled.add(mutation);

            const unsettled = client.getMutationCache().findAll({
              mutationKey: ["launch"],
              status: "pending",
              predicate: (other) => !settled.has(other),
            });

            if (unsettled.length > 0) {
              return undefined;
            }

            return client.invalidateQueries({ queryKey: ["launch"] });
          },
        }),
      });
    }),
    provideLaunchQueries(),
  ],
};
