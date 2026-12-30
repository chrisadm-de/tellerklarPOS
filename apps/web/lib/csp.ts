// Report-only remains the deployment default. Keep this policy shared by the
// proxy and its tests; promotion to enforcement requires the documented checks.
export function buildCsp({ nonce, development = false, socketUrl = "" }: {
  nonce: string;
  development?: boolean;
  socketUrl?: string;
}): string {
  let pollingOrigin = "";
  try {
    const url = new URL(socketUrl);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) {
      // Socket.IO also uses HTTP long-polling. Only the origin belongs in CSP,
      // never credentials, a namespace path, query parameters or fragments.
      url.protocol = url.protocol.replace("ws", "http");
      pollingOrigin = ` ${url.origin}`;
    }
  } catch { /* The default same-origin gateway needs no extra source. */ }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self'",
    // C13: `ws:`/`wss:` here allowed a socket to ANY host, which defeats the
    // point of connect-src on a page that holds an authenticated session. The
    // realtime client connects to this same origin (lib/ws-url.ts: /socket.io is
    // proxied by Next), so 'self' covers it; a separately configured gateway is
    // added from its own URL below, as an exact origin. A LAN print bridge is
    // reached over plain fetch to its own host, which an install that uses one
    // names in NEXT_PUBLIC_WS_URL (scheme+host+port) rather than by wildcard.
    `connect-src 'self'${pollingOrigin}`,
    // Next links preserve the original document's CSP during navigation to
    // /docs, so its existing walkthrough origin must be permitted at entry too.
    "frame-src 'self' https://www.youtube.com",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // report-to requires secure endpoints; report-uri also covers HTTP LANs.
    "report-uri /csp-report",
  ].join("; ");
}
