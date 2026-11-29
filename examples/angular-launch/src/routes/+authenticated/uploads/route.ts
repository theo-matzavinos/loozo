import { defineRoute } from "@loozo/angular-launch";
import { uploadSchema } from "../../../upload-input.server";
import parent from "../route";

// What the procedure middleware saw of each call's input, for its handler to report.
const middlewareSaw = new WeakMap<object, boolean>();

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  let hex = "";

  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, "0");
  }

  return hex;
}

// A labelled upload of 1–5 files, as a mutation with file inputs.
export default defineRoute("uploads", { parent }).remote(({ mutation }) => ({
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

        for (const file of input.files) {
          files.push({
            name: file.name,
            type: file.type,
            size: file.size,
            lastModified: file.lastModified,
            sha256: await sha256(file),
          });
        }

        return context.db.uploads.saveForUser(context.user.id, {
          label: input.label,
          middlewareSawFiles: middlewareSaw.get(input) ?? false,
          files,
        });
      },
    }),
  },
}));
