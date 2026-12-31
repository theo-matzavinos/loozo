import { numberParam } from "@loozo/angular-router";

// A second root-level branch, beside chat: /(chat:chat/7//detail:notice/1).
/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("notice/$id", { outlet: "detail", params: { id: numberParam } }, { id: "src/routes/notice/$id/route.ts" });
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
