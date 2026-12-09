import type { BuilderContext } from "@angular-devkit/architect";
import type { GenerationOptions } from "../generation/run.js";

// The option checks ng add runs too. Its schematic loads this module before the CLI has made the
// router resolvable, so nothing here may import @loozo/angular-router at runtime.

export type JsonObject = NonNullable<Parameters<BuilderContext["scheduleBuilder"]>[1]>;

export function validateLaunchOptions(
  value: JsonObject,
): asserts value is JsonObject & GenerationOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Launch options must be an object");
  }

  for (const key of ["tsconfig", "outDirectory"] as const) {
    const option = value[key];

    if (typeof option !== "string" || option.trim() === "") {
      throw new Error(`Launch option ${key} must be a nonempty string`);
    }
  }

  const scanDirectories = value.scanDirectories;

  if (
    !Array.isArray(scanDirectories) ||
    scanDirectories.length !== 1 ||
    scanDirectories.some((scan) => typeof scan !== "string" || scan.trim() === "")
  ) {
    throw new Error("scanDirectories must contain exactly one nonempty string");
  }

  for (const key of ["tanstackQuery", "translateSegments", "check"] as const) {
    if (Object.hasOwn(value, key) && typeof value[key] !== "boolean") {
      throw new Error(`${key} must be a boolean`);
    }
  }
}

export function message(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}
