// Numeric DOM flags avoid requiring a browser-global `Node` on the server.
const DISCONNECTED = 1;
const PRECEDING = 2;
const FOLLOWING = 4;

/**
 * @internal Package-private, exported as `ɵdocumentOrder` for the other entry points; not an
 * application API. Sort comparator for elements in document order. Elements in no common tree
 * compare equal.
 */
export function documentOrder(left: Element, right: Element): number {
  const position = left.compareDocumentPosition(right);

  if ((position & DISCONNECTED) !== 0) {
    return 0;
  }

  if ((position & FOLLOWING) !== 0) {
    return -1;
  }

  if ((position & PRECEDING) !== 0) {
    return 1;
  }

  return 0;
}
