import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";

/** Writes `file` below `root`, creating its directories. */
export async function put(root, file, text) {
  const path = resolve(root, file);

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

function isGenerated(name) {
  return name.includes(".generated.");
}

/**
 * The files below `root` whose name `filter` accepts, by default the generated ones, with their
 * bytes and modification time in nanoseconds. Bytes that aren't UTF-8 text are kept as base64.
 */
export async function snapshot(root, filter = isGenerated) {
  const files = {};

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);

      if (entry.isDirectory()) {
        await visit(path);
      } else if (filter(entry.name)) {
        const [content, info] = await Promise.all([readFile(path), stat(path, { bigint: true })]);
        const text = content.toString("utf8");

        // Keyed with / on every platform, as the tests look files up.
        files[relative(root, path).split(sep).join("/")] = {
          bytes: Buffer.from(text).equals(content) ? text : content.toString("base64"),
          mtime: String(info.mtimeNs),
        };
      }
    }
  }

  await visit(root);

  return files;
}
