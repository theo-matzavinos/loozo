/** The integers from 0 up to `length`, excluding it. */
export function range(length) {
  return Array.from({ length }, (_, index) => index);
}
