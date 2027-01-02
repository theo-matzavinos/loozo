import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Use the same search declaration on Router and Launch routes in the packed consumers.
export const codecs = `import { arrayParam, enumParam, numberParam, remembered, retained, stringParam, withFallback } from '@loozo/angular-router';`;
export const search = `{
  size: withFallback(numberParam, 20),
  names: arrayParam(stringParam),
  filter: retained(stringParam),
  sort: remembered(stringParam, 'orders.sort'),
  page: retained(remembered(withFallback(numberParam, 1), 'orders.page')),
  tags: remembered(retained(arrayParam(enumParam(['a', 'b']))), 'orders.tags'),
}`;

// Recheck only the emitted declarations. Importing the source here would hide lost types.
export async function checkDeclarations(directory, compile, extra = "") {
  const options = { strict: true, target: "ES2022", types: [], rootDir: "." };
  await writeFile(
    join(directory, "tsconfig.emit.json"),
    JSON.stringify({
      compilerOptions: {
        ...options,
        module: "ESNext",
        moduleResolution: "Bundler",
        declaration: true,
        emitDeclarationOnly: true,
        outDir: "emitted",
      },
      files: [
        "src/routes/route.ts",
        "src/routes/route.generated.ts",
        "src/routes/destination.generated.ts",
      ],
    }),
  );
  await compile("emit");
  await writeFile(
    join(directory, "read.ts"),
    `
import { createUrl } from '@loozo/angular-router';
import authored from './emitted/src/routes/route.js';
import { injectRoute } from './emitted/src/routes/route.generated.js';
import { destination } from './emitted/src/routes/destination.generated.js';
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
declare function exact<T extends true>(): void;
const handle = injectRoute();
const values = handle.search();
exact<Equal<typeof values.size, number>>();
exact<Equal<typeof values.names, readonly string[]>>();
exact<Equal<typeof values.filter, string | undefined>>();
exact<Equal<typeof values.sort, string | undefined>>();
exact<Equal<typeof values.page, number>>();
exact<Equal<typeof values.tags, readonly ('a' | 'b')[]>>();
createUrl(authored, { search: { page: 2, tags: ['a', 'b'] } });
// @ts-expect-error The authored route only accepts declared enum members.
createUrl(authored, { search: { tags: ['other'] } });
// @ts-expect-error The authored route requires a numeric page.
createUrl(authored, { search: { page: '2' } });
createUrl(destination, { search: { page: 2, tags: ['a', 'b'] } });
// @ts-expect-error Only the declared enum members can be written.
createUrl(destination, { search: { tags: ['other'] } });
// @ts-expect-error A fallback doesn't change the input type.
createUrl(destination, { search: { page: '2' } });
${extra}
`,
  );
  for (const [moduleResolution, module] of [
    ["Bundler", "ESNext"],
    ["NodeNext", "NodeNext"],
  ]) {
    const name = "read-" + moduleResolution;
    await writeFile(
      join(directory, "tsconfig." + name + ".json"),
      JSON.stringify({
        compilerOptions: { ...options, module, moduleResolution, noEmit: true },
        files: ["read.ts"],
      }),
    );
    await compile(name);
  }
}
