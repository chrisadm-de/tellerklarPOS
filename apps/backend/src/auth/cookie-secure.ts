// Whether the session cookie may be marked `Secure`.
//
// A `Secure` cookie is silently dropped by every browser on a plain `http://`
// origin — including the default `http://<lan-ip>:1995` this app is normally
// reached at. Deriving this from `NODE_ENV === 'production'` (the old behavior)
// meant every Docker deployment set `Secure` on the session cookie yet was served
// over HTTP, so login "succeeded" but the browser never stored the cookie and
// every following request came back 401 Unauthorized.
//
// So it is decided per request from how the request actually arrived:
// `req.secure` is true when Express saw TLS, or — with TRUST_PROXY set — when a
// proxy asserted `X-Forwarded-Proto: https` (see main.ts, which refuses
// `trust proxy` values that would let any client spoof its address). That gives
// a `Secure` cookie on an HTTPS tunnel without breaking the documented LAN-HTTP
// default, and it is strictly better than one static default for both cases.
//
// COOKIE_SECURE overrides in either direction: `true` forces `Secure` (a proxy
// that terminates TLS but does not set X-Forwarded-Proto), `false` forces it off
// (TLS terminated somewhere Express cannot see, e.g. a tunnel that rewrites the
// header to `http`).
export interface SecureRequestLike {
  req?: { secure?: boolean };
}

export function isCookieSecure(res?: SecureRequestLike): boolean {
  const forced = process.env.COOKIE_SECURE;
  if (forced === 'true') return true;
  if (forced === 'false') return false;
  return res?.req?.secure === true;
}
