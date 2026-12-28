/** A Standard Schema that passes values `check` accepts and fails others with `message`. */
export function schema(check, message) {
  return {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        if (!check(value)) {
          return { issues: [{ message }] };
        }

        return { value };
      },
    },
  };
}
