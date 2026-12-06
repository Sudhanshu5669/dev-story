// Who may change things through the hub. The hub listens on 127.0.0.1 only, but any web page
// open in the user's browser can still *send* requests to 127.0.0.1. Once the hub can start
// agents that spend money, it has to tell "the board asked" apart from "some other site asked".
//
// Layers, each covering gaps in the others:
//   1. Host header must name us (in hub.js): blocks DNS rebinding.
//   2. POST bodies must be application/json (in hub.js): forces a CORS preflight we never grant.
//   3. isTrustedRequest(): the browser's own statement of where the request came from.
//   4. hasToken(): run endpoints need a secret only pages served by this hub can read.

import crypto from 'node:crypto';

/** The origins the board itself is served from on this port. */
export function ownOrigins(port) {
  return new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]);
}

/**
 * Did this state-changing request come from our own pages (or from a non-browser client)?
 * Same rules as Go's http.CrossOriginProtection:
 *   - Sec-Fetch-Site set by the browser: only "same-origin" and "none" (typed by the user) pass.
 *     "same-site" fails too: another dev server on localhost:3000 is same-site with us.
 *   - Otherwise, an Origin header must match one of our origins exactly. No prefix or pattern
 *     matching: http://127.0.0.1:4747.evil.example must not pass.
 *   - Neither header: not a browser (the CLI, tests), so CSRF doesn't apply.
 * @returns {{ ok: boolean, reason?: string }}
 */
export function isTrustedRequest(headers, port) {
  const site = String(headers['sec-fetch-site'] || '').toLowerCase();
  if (site) {
    if (site === 'same-origin' || site === 'none') return { ok: true };
    return { ok: false, reason: `cross-origin request refused (Sec-Fetch-Site: ${site})` };
  }
  const origin = headers.origin;
  if (origin == null || origin === '') return { ok: true };
  if (ownOrigins(port).has(String(origin).toLowerCase())) return { ok: true };
  return { ok: false, reason: `cross-origin request refused (Origin: ${origin})` };
}

/** A fresh secret per hub process; pages from this hub fetch it from /api/session. */
export function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/** Constant-time comparison, so response timing doesn't leak how much of a guess was right. */
export function hasToken(headers, token) {
  const given = Buffer.from(String(headers['x-devstory-token'] || ''));
  const want = Buffer.from(String(token));
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}
