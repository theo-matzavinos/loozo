import { numberParam } from "@loozo/angular-router";

/** This route's destination: an inert URL reference for createUrl, handle link/navigate, redirect targets and the active route's is/contains. */ const routegen$destination = routegen$defineDestination("teams/$teamId", { params: { teamId: numberParam } }, { id: "src/routes/teams/$teamId/route.ts", segments: [$localize`:URL path segment|One segment of page URLs, without "/". Changing it changes links and bookmarks.@@route.segment.teams:teams`] });
import { defineDestination as routegen$defineDestination } from "@loozo/angular-router/_generated";
export { routegen$destination as destination };
// @loozo/angular-router routegen: owned destination.generated.ts
