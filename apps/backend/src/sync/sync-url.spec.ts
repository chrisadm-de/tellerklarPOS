import { assertSyncUrl } from './sync-url';

// Remember the original value so the allowlist tests never leak the env var
// into other suites.
const ENV_KEY = 'SYNC_ALLOWED_HOSTS';
const originalEnv = process.env[ENV_KEY];

afterEach(() => {
  if (originalEnv === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = originalEnv;
});

describe('assertSyncUrl', () => {
  it('accepts a public https URL', () => {
    expect(assertSyncUrl('https://orders.example.com')).toBe(
      'https://orders.example.com',
    );
    expect(assertSyncUrl('https://orders.example.com/path/')).toBe(
      'https://orders.example.com/path/',
    );
  });

  it('rejects http:// when no allowlist is configured', () => {
    expect(() => assertSyncUrl('http://orders.example.com')).toThrow(/https:/);
  });

  it('rejects private and loopback hosts even over https', () => {
    for (const bad of [
      'https://localhost/api',
      'https://127.0.0.1/api',
      'http://10.1.2.3/api',
      'https://169.254.169.254/latest/meta-data',
      'https://192.168.5.4/api',
      'https://172.16.0.9/api',
      'https://172.31.255.1/api',
      'https://[::1]/api',
      'https://server.internal/api',
      'https://box.local/api',
    ]) {
      expect(() => assertSyncUrl(bad)).toThrow(/internal|https:/);
    }
    // Hostnames that merely contain a number are fine; the IP-literal check
    // must not over-reach.
    expect(() => assertSyncUrl('https://db1.example.com/api')).not.toThrow();
  });

  it('rejects any dotted-quad IP literal as a sync server', () => {
    // 172.20 is inside the private range; 8.8.8.8 is public but an IP literal
    // is never a legitimate sync-server address in this product.
    expect(() => assertSyncUrl('https://172.20.1.1/api')).toThrow(/internal/);
    expect(() => assertSyncUrl('https://8.8.8.8/api')).toThrow(/internal/);
  });

  it('SYNC_ALLOWED_HOSTS pins the exact host', () => {
    process.env[ENV_KEY] = 'orders.example.com,.tellerklar.de';
    expect(() => assertSyncUrl('https://orders.example.com/api')).not.toThrow();
    expect(() => assertSyncUrl('https://eu1.tellerklar.de/api')).not.toThrow();
    expect(() => assertSyncUrl('https://evil.example.net/api')).toThrow(
      /Allowed:/,
    );
  });

  it('SYNC_ALLOWED_HOSTS can explicitly permit an http origin with port', () => {
    process.env[ENV_KEY] =
      'http://192.168.1.10:8080,https://orders.example.com';
    expect(() => assertSyncUrl('https://orders.example.com/api')).not.toThrow();
    expect(() => assertSyncUrl('http://192.168.1.10:8080/api')).not.toThrow();
    expect(() => assertSyncUrl('http://192.168.1.10:9999/api')).toThrow(
      /Allowed:/,
    );
  });

  it('non-http(s) schemes and junk are rejected', () => {
    expect(() => assertSyncUrl('file:///etc/passwd')).toThrow(/https:/);
    expect(() => assertSyncUrl('ftp://x.example.com')).toThrow(/https:/);
    expect(() => assertSyncUrl('not a url')).toThrow(/server address/i);
  });
});
