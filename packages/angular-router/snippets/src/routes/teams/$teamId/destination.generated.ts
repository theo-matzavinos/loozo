import { numberParam } from "@loozo/angular-router";

/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("teams/$teamId", {
  params: { teamId: numberParam },
  search: { score: numberParam },
}, { id: "src/routes/teams/$teamId/route.ts" })

;
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
