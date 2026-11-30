import type { Schema } from "@loozo/angular-launch/server";

export interface FileIdInput {
  readonly id: string;
}

// A stored file's id: a non-secret identifier, since it travels in the file URL.
export const fileIdSchema: Schema<FileIdInput> = {
  "~standard": {
    version: 1,
    vendor: "uploads",
    validate(value) {
      if (
        typeof value !== "object" ||
        value === null ||
        !("id" in value) ||
        typeof value.id !== "string"
      ) {
        return { issues: [{ message: "Expected a file id", path: ["id"] }] };
      }

      return { value: { id: value.id } };
    },
  },
};
