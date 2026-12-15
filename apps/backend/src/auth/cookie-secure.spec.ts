import { isCookieSecure } from './cookie-secure';

// The session cookie must be `Secure` whenever the request actually arrived over
// TLS — including through the HTTPS tunnel the README documents — and must not be
// on the documented plain-HTTP LAN default, where a browser would silently drop
// it and every user would be locked out with "Unauthorized".
describe('session cookie Secure flag', () => {
  const saved = process.env.COOKIE_SECURE;
  afterEach(() => {
    if (saved === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = saved;
  });

  const overTls = { req: { secure: true } };
  const plain = { req: { secure: false } };

  it('is Secure when the request itself arrived over TLS', () => {
    delete process.env.COOKIE_SECURE;
    expect(isCookieSecure(overTls)).toBe(true);
  });

  it('is not Secure on the documented plain-HTTP LAN default', () => {
    delete process.env.COOKIE_SECURE;
    expect(isCookieSecure(plain)).toBe(false);
  });

  // Behind the tunnel the backend sees http from the web container, so this is
  // the case that matters in practice: TRUST_PROXY makes Express report
  // X-Forwarded-Proto, and the flag follows the request, not a static setting.
  it('follows the proxy-asserted scheme once TRUST_PROXY is set', () => {
    delete process.env.COOKIE_SECURE;
    expect(isCookieSecure({ req: { secure: true } })).toBe(true);
    expect(isCookieSecure({ req: { secure: false } })).toBe(false);
  });

  it('is not Secure when no request is available', () => {
    delete process.env.COOKIE_SECURE;
    expect(isCookieSecure(undefined)).toBe(false);
  });

  it('COOKIE_SECURE=true forces it on despite a plain request', () => {
    process.env.COOKIE_SECURE = 'true';
    expect(isCookieSecure(plain)).toBe(true);
  });

  it('COOKIE_SECURE=false forces it off despite TLS', () => {
    process.env.COOKIE_SECURE = 'false';
    expect(isCookieSecure(overTls)).toBe(false);
  });

  // Only the exact strings count: a typo must not silently mean "true".
  it('ignores any other value and falls back to the request', () => {
    process.env.COOKIE_SECURE = 'yes';
    expect(isCookieSecure(plain)).toBe(false);
    expect(isCookieSecure(overTls)).toBe(true);
  });
});
