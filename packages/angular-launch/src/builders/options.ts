import { targetFromTargetString, type BuilderContext } from "@angular-devkit/architect";
import { checkLocaleTableDefine, projectLocalization } from "@loozo/angular-router/_generation";
import type { GenerationOptions } from "../generation/run.js";
import { validateLaunchOptions, type JsonObject } from "./launch-options.js";

export const applicationBuilder = "@loozo/angular-launch:application";

// Launch options drive generation; everything else belongs to Angular's application builder,
// except define.loozoRouterLocales, which the builders set for the router's locale table.
export function split(options: JsonObject): { launch: GenerationOptions; official: JsonObject } {
  validateLaunchOptions(options);

  const {
    tsconfig,
    scanDirectories,
    outDirectory,
    tanstackQuery,
    translateSegments,
    check,
    ...official
  } = options;
  const launch: GenerationOptions = { tsconfig, scanDirectories, outDirectory };

  checkLocaleTableDefine(official.define);

  if (tanstackQuery !== undefined) {
    launch.tanstackQuery = tanstackQuery;
  }

  if (translateSegments !== undefined) {
    launch.translateSegments = translateSegments;
  }

  if (check !== undefined) {
    launch.check = check;
  }

  return { launch, official };
}

// Launch options for serve come from its build target, resolved as Angular's dev server resolves it.
// The official options give the locale table its baseHref and localize; project is the build
// target's.
export async function buildTargetOptions(
  context: BuilderContext,
  buildTarget: string,
): Promise<{ launch: GenerationOptions; official: JsonObject; project: string }> {
  const project = context.target?.project;

  if (!project) {
    throw new Error("The serve builder must run as a project target");
  }

  const target = targetFromTargetString(buildTarget, project, "build");
  const [builder, raw] = await Promise.all([
    context.getBuilderNameForTarget(target),
    context.getTargetOptions(target),
  ]);

  if (builder !== applicationBuilder) {
    throw new Error(
      `buildTarget ${target.project}:${target.target} must use ${applicationBuilder}, not ${builder}`,
    );
  }

  const options = await context.validateOptions(raw, builder);
  const { launch, official } = split(options);

  if (launch.check === true) {
    throw new Error("Serve writes generated files; its buildTarget must not resolve check: true");
  }

  if (launch.translateSegments === true) {
    launch.localization = await projectLocalization(context, target.project, official.polyfills);
  }

  return { launch, official, project: target.project };
}
