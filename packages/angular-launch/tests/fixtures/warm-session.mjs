import { createCompilerState, runGeneration } from "../../dist/generation/run.js";

/** Sequential passes over one compiler state, as the serve builder runs them. */
export function createWarmSession(workspace, options) {
  const compiler = createCompilerState();

  return {
    generate: ({ check = false } = {}, stopped = () => false) =>
      runGeneration(
        workspace,
        { ...options, check },
        { stopped, label: "warm session test", compiler },
      ),
  };
}
