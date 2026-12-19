import { defineRoute, numberParam } from "@loozo/angular-router";

// A second root-level branch, beside chat: /(chat:chat/7//detail:notice/1).
export default defineRoute("notice/$id", { outlet: "detail", params: { id: numberParam } });
