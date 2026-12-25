import { existsSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

if (!process.env.PKG) {
  throw new Error("Set PKG to the installed packages/angular-router directory");
}

const root = pathToFileURL(realpathSync(process.env.PKG) + "/");
const core = new URL("_core/src/", root);
const generated = new URL("_generated/src/", root);

if (!existsSync(new URL("index.ts", core)) || !existsSync(new URL("index.ts", generated))) {
  throw new Error(`Missing router sources under ${root.href}`);
}

registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL;
    const inRouter = parent?.startsWith(core.href) || parent?.startsWith(generated.href);

    if (inRouter) {
      if (specifier === "@loozo/angular-router/_core") {
        return next(new URL("index.ts", core).href, context);
      }

      if (/^\.{1,2}\/.*\.js$/.test(specifier)) {
        const sibling = new URL(specifier.slice(0, -3) + ".ts", parent);

        if (existsSync(sibling)) {
          return next(sibling.href, context);
        }
      }
    }

    return next(specifier, context);
  },
});
