/**
 * api.js – talking to the local Python server (server.py).
 * Both throw an Error carrying the server's message when a request fails.
 */

async function parse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || res.statusText);
  return data;
}

/** GET a JSON endpoint, e.g. getJSON('/api/state'). */
export async function getJSON(path) {
  return parse(await fetch(path));
}

/**
 * POST (or PUT) JSON. The server only accepts writes sent as
 * application/json, which other websites can't send to it.
 */
export async function send(path, body = {}, method = 'POST') {
  return parse(await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
}
