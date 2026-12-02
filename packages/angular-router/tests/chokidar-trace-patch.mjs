// TEMPORARY casing diagnostics (strip before sign-off; CI only). Patches the installed chokidar
// 5.0.0 so that, with LOOZO_SERVE_TRACE=1, it records into serve's trace: every native callback
// before chokidar acts on it, each directory rescan's start, end, duration and listing, rescans
// refused by the readdir throttle, the throttle's timer expiring with a pending count, and native
// watcher errors, the swallowed Windows EPERM included. Each patched file is copied to a new inode
// first, so the package store it was linked from stays untouched.
import { copyFile, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const directory = process.argv[2];
const helper = `const __loozoTrace = (...parts) => { if (process.env.LOOZO_SERVE_TRACE === "1") ((globalThis.__loozoServeTrace ??= [])).push([Date.now(), ...parts]); };\n`;

async function patch(file, edits) {
  const path = join(directory, file);
  let text = await readFile(path, "utf8");

  for (const [from, to] of edits) {
    if (text.split(from).length !== 2) {
      throw new Error(`${file}: expected one occurrence of ${JSON.stringify(from.slice(0, 60))}`);
    }

    text = text.replace(from, to);
  }

  await copyFile(path, `${path}.unlinked`);
  await rename(`${path}.unlinked`, path);
  await writeFile(path, helper + text);
}

await patch("handler.js", [
  [
    "    const handleEvent = (rawEvent, evPath) => {\n        listener(path);",
    "    const handleEvent = (rawEvent, evPath) => {\n        __loozoTrace(\"ck-native\", rawEvent, evPath, path);\n        listener(path);",
  ],
  [
    "            if (isWindows && error.code === 'EPERM') {\n                try {",
    "            __loozoTrace(\"ck-watch-error\", path, error.code, String(error));\n            if (isWindows && error.code === 'EPERM') {\n                try {",
  ],
  [
    "                catch (err) {\n                    // do nothing\n                }",
    "                catch (err) {\n                    __loozoTrace(\"ck-watch-error-swallowed\", path, err?.code);\n                }",
  ],
  [
    "        throttler = this.fsw._throttle('readdir', throttleKey, 1000);\n        if (!throttler)\n            return;",
    "        throttler = this.fsw._throttle('readdir', throttleKey, 1000);\n        if (!throttler) {\n            __loozoTrace(\"ck-read-throttled\", directory);\n            return;\n        }\n        const __loozoRead = Date.now();\n        __loozoTrace(\"ck-read-start\", directory, __loozoRead);",
  ],
  [
    "                const wasThrottled = throttler ? throttler.clear() : false;",
    "                const wasThrottled = throttler ? throttler.clear() : false;\n                __loozoTrace(\"ck-read-end\", directory, __loozoRead, Date.now() - __loozoRead, wasThrottled, [...current]);",
  ],
]);

await patch("index.js", [
  [
    "        timeoutObject = setTimeout(clear, timeout);",
    "        timeoutObject = setTimeout(() => {\n            if (actionType === 'readdir') {\n                __loozoTrace(\"ck-throttle-expired\", path, action.get(path)?.count ?? 0);\n            }\n            clear();\n        }, timeout);",
  ],
]);

console.log(`patched chokidar in ${directory}`);
