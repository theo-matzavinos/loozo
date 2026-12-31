import { numberParam } from "@loozo/angular-router";
import { destination as parent } from "../../destination.generated.js";

// A second branch at teams/$teamId, beside the team's detail.
/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("notes/$id", { parent, outlet: "aside", params: { id: numberParam } }, { id: "src/routes/teams/$teamId/notes/$id/route.ts" });
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
