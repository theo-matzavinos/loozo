import { numberParam, withFallback } from "@loozo/angular-router";

/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("handle-only/$id", {
  params: { id: numberParam },
  search: { score: numberParam, page: withFallback(numberParam, 1) },
}, { id: "src/routes/handle-only/$id/route.ts" });
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
