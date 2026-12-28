/** The errors' kinds, in order, as the fixtures print them. */
export function errorKinds(errors: readonly { readonly kind: string }[]): string {
  return errors.map((error) => error.kind).join(",");
}
