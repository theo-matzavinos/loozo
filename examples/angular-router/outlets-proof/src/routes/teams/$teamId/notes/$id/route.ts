import { defineRoute, numberParam } from "@loozo/angular-router";
import parent from "../../route.js";

// A second branch at teams/$teamId, beside the team's detail.
export default defineRoute("notes/$id", { parent, outlet: "aside", params: { id: numberParam } });
