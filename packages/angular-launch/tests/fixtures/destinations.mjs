// Genuine destinations for redirect() in tests, defined the way a destination.generated.ts
// defines them.
import { defineDestination, numberParam, stringParam } from "@loozo/angular-router/_core";

export const root = defineDestination("", {}, { id: "src/routes/route.ts" });
export const signIn = defineDestination("sign-in", {}, { id: "src/routes/sign-in/route.ts" });
export const elsewhere = defineDestination(
  "elsewhere",
  {},
  { id: "src/routes/elsewhere/route.ts" },
);
export const todos = defineDestination("todos", {}, { id: "src/routes/todos/route.ts" });
export const todo = defineDestination(
  "todos/$id",
  { params: { id: numberParam }, fragments: ["title"] },
  { id: "src/routes/todos/$id/route.ts" },
);
export const signInNext = defineDestination(
  "sign-in",
  { search: { next: stringParam } },
  { id: "src/routes/sign-in/route.ts" },
);
export const account = defineDestination(
  "account/$id/sign-in",
  { params: { id: stringParam } },
  { id: "src/routes/account/$id/sign-in/route.ts" },
);
export const help = defineDestination(
  "help/$topic[]",
  { params: { topic: stringParam } },
  { id: "src/routes/help/$topic[]/route.ts" },
);
export const docs = defineDestination("docs", {}, { id: "src/routes/docs/route.ts" });
export const docsOld = defineDestination(
  "old",
  { parent: docs },
  { id: "src/routes/docs/old/route.ts" },
);
export const pathless = defineDestination(
  "",
  { parent: docs },
  { id: "src/routes/docs/+pathless/route.ts" },
);
// Named-outlet destinations: a nested branch below a static and below a dynamic anchor, a
// root branch whose outlet name is also a route word, a catchall branch and a branch with no
// static segment.
export const products = defineDestination("products", {}, { id: "src/routes/products/route.ts" });
export const productItem = defineDestination(
  "item/$id",
  { parent: products, outlet: "detail", params: { id: stringParam } },
  { id: "src/routes/products/item/$id/route.ts" },
);
export const productShelf = defineDestination(
  "shelf/$rest[]",
  { parent: products, outlet: "detail", params: { rest: stringParam } },
  { id: "src/routes/products/shelf/$rest[]/route.ts" },
);
export const teams = defineDestination(
  "teams/$team",
  { params: { team: stringParam } },
  { id: "src/routes/teams/$team/route.ts" },
);
export const teamItem = defineDestination(
  "item/$id",
  { parent: teams, outlet: "detail", params: { id: stringParam } },
  { id: "src/routes/teams/$team/item/$id/route.ts" },
);
export const chat = defineDestination(
  "chat/$id",
  { outlet: "chat", params: { id: stringParam } },
  { id: "src/routes/chat/$id/route.ts" },
);
export const note = defineDestination(
  "$note",
  { outlet: "aside", params: { note: stringParam } },
  { id: "src/routes/$note/route.ts" },
);
