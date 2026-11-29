import type { Schema } from "@loozo/angular-launch/server";

export interface UploadInput {
  readonly label: string;
  readonly files: readonly File[];
}

// Below the server's 10 MiB body cap, so a schema refusal is reachable before it.
export const uploadLimits = { files: 5, fileBytes: 5 * 1024 * 1024 };

// A non-empty label and 1–5 files of at most 5 MB each. A file's name, type and timestamp are
// what the browser claims; only its size is measured.
export const uploadSchema: Schema<UploadInput> = {
  "~standard": {
    version: 1,
    vendor: "uploads",
    validate(value) {
      if (
        typeof value !== "object" ||
        value === null ||
        !("label" in value) ||
        !("files" in value)
      ) {
        return { issues: [{ message: "Enter a label and choose files", path: [] }] };
      }

      const { label, files } = value;
      const issues: { message: string; path: (string | number)[] }[] = [];

      if (typeof label !== "string" || label.trim() === "") {
        issues.push({ message: "Enter a label", path: ["label"] });
      }

      const hasFileCount =
        Array.isArray(files) && files.length >= 1 && files.length <= uploadLimits.files;

      if (!hasFileCount) {
        issues.push({ message: `Choose 1–${uploadLimits.files} files`, path: ["files"] });
      } else {
        for (const [index, file] of files.entries()) {
          if (!(file instanceof File)) {
            issues.push({ message: "Expected a file", path: ["files", index] });
          } else if (file.size > uploadLimits.fileBytes) {
            issues.push({ message: "Each file must be at most 5 MB", path: ["files", index] });
          }
        }
      }

      if (issues.length > 0 || typeof label !== "string" || !Array.isArray(files)) {
        return { issues };
      }

      return { value: { label: label.trim(), files } };
    },
  },
};
