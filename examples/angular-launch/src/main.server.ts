import { bootstrapApplication } from "@angular/platform-browser";
import type { BootstrapContext } from "@angular/platform-browser";
import { finishLaunchRendering } from "../generated/ssr.generated";
import { App } from "./app";
import { serverConfig } from "./config.server";

export default async function bootstrap(context: BootstrapContext) {
  const app = await bootstrapApplication(App, serverConfig, context);

  return finishLaunchRendering(app);
}
