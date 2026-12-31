import { numberParam } from "@loozo/angular-router";
import { destination as team } from "../../destination.generated.js";


/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("old-items/$id", {
  parent: team,
  params: { id: numberParam },
  fragments: ["old"],
}, { id: "src/routes/teams/$teamId/old-items/$id/route.ts" })



;
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
