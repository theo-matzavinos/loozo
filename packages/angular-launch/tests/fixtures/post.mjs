/** A browser's RPC request, with `alice` signed in unless `cookie` says otherwise. */
export function post(path, input, { cookie = "alice" } = {}) {
  const headers = { origin: "http://test", "content-type": "application/json" };

  if (cookie !== null) {
    headers.cookie = cookie;
  }

  return new Request(`http://test${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ input }),
  });
}
