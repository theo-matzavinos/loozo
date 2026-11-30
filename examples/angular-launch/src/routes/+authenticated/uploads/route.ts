import { defineRoute } from "@loozo/angular-launch";
import { fileIdSchema } from "../../../file-id-input.server";
import { uploadSchema } from "../../../upload-input.server";
import parent from "../route";

// What the procedure middleware saw of each call's input, for its handler to report.
const middlewareSaw = new WeakMap<object, boolean>();

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  let hex = "";

  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, "0");
  }

  return hex;
}

// A test-only script for the destination check: it counts its runs in the page that loads it.
const proofScript = "window.__launchFileScript = (window.__launchFileScript ?? 0) + 1;";

// A labelled upload of 1–5 files, as a mutation with file inputs; the last upload's files,
// listed by a query and served by a file procedure.
export default defineRoute("uploads", { parent }).remote(({ query, mutation, file }) => ({
  uploads: {
    add: mutation({
      input: uploadSchema,
      use: [
        async ({ input, next }) => {
          let sawFiles = true;

          for (const file of input.files) {
            if (!(file instanceof File)) {
              sawFiles = false;
            }
          }

          middlewareSaw.set(input, sawFiles);

          return next();
        },
      ],
      handler: async ({ input, context }) => {
        const files = [];
        const contents = [];

        for (const file of input.files) {
          const bytes = new Uint8Array(await file.arrayBuffer());

          contents.push(bytes);
          files.push({
            name: file.name,
            type: file.type,
            size: file.size,
            lastModified: file.lastModified,
            sha256: await sha256(bytes),
          });
        }

        return context.db.uploads.saveForUser(
          context.user.id,
          {
            label: input.label,
            middlewareSawFiles: middlewareSaw.get(input) ?? false,
            files,
          },
          contents,
        );
      },
    }),
    last: query({ handler: ({ context }) => context.db.uploads.lastForUser(context.user.id) }),
    // One of the user's stored files, typed by its bytes: a replaced or another user's id is
    // MISSING.
    content: file({
      input: fileIdSchema,
      errors: { MISSING: { status: 404, message: "No such file", data: fileIdSchema } },
      handler: ({ context, input, errors }) => {
        const stored = context.db.uploads.fileForUser(context.user.id, input.id);

        if (stored === undefined) {
          throw errors.MISSING(input);
        }

        return stored;
      },
    }),
    // Test-only: the same file, cacheable for a minute, for the cache regressions.
    cached: file({
      input: fileIdSchema,
      errors: { MISSING: { status: 404, message: "No such file", data: fileIdSchema } },
      handler: ({ context, input, errors, response }) => {
        context.stats.cachedFileCalls += 1;

        const stored = context.db.uploads.fileForUser(context.user.id, input.id);

        if (stored === undefined) {
          throw errors.MISSING(input);
        }

        response.headers.set("cache-control", "private, max-age=60");

        return stored;
      },
    }),
    // Test-only: a cacheable script payload, which a <script src> must never run.
    script: file({
      handler: ({ context, response }) => {
        context.stats.scriptFileCalls += 1;
        response.headers.set("cache-control", "private, max-age=60");

        return new Blob([proofScript], { type: "text/javascript" });
      },
    }),
  },
}));
