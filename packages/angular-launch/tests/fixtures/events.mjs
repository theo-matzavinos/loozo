/** An event stream response's events, as text. */
export async function events(response) {
  const text = await response.text();

  return text.split("\n\n").filter((event) => event !== "");
}
