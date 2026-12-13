import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../modules/webhooks/net-guard';

// Sync clients fetch a server-administered URL and send SYNC_API_KEY plus
// ledger data to it (SSRF + exfiltration vector). Private/internal hosts are
// always rejected; when SYNC_ALLOWED_HOSTS is set it is a comma-separated
// allowlist of hosts (e.g. "orders.example.com,.tellerklar.de") the server
// address must match, and http:// is only accepted for hosts on that list.
const BLOCKED_HOST =
  /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;
const isPrivateV6 = /^(f[cd][0-9a-f]{2}:|fe80:|fc00|fd00)/i; // ULA fc00::/7, link-local fe80::/10

const hostMatches = (host: string, entry: string) =>
  entry.startsWith('.')
    ? host.endsWith(entry) || host.slice(1) === entry
    : host === entry;

export function assertSyncUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException(
      'Enter the server address, e.g. https://orders.example.com',
    );
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:')
    throw new BadRequestException(
      'The server address must start with https://',
    );
  const host = u.hostname.toLowerCase();
  const portPart = u.port ? ':' + u.port : '';
  const origin = `${u.protocol}//${host}${portPart}`;
  const allowRaw = (process.env.SYNC_ALLOWED_HOSTS ?? '').trim();
  if (allowRaw) {
    // Exact-origin entries are the operator's explicit override: an
    // on-prem sync server at a LAN address is permitted when named
    // verbatim (scheme + host + port). Bare host entries allow https only.
    const hit = allowRaw
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean)
      .some((entry) => {
        if (entry.includes('://')) return entry === origin;
        // Bare host entries allow https only, any port.
        return u.protocol === 'https:' && hostMatches(host, entry);
      });
    if (hit) return raw;
    throw new BadRequestException(
      `This server address is not allowed here. Allowed: ${allowRaw}`,
    );
  }
  if (u.protocol === 'http:')
    throw new BadRequestException('The server address must use https://');
  // IP literals and internal names can never be a real sync server.
  if (
    BLOCKED_HOST.test(host) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    isPrivateV6.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  )
    throw new BadRequestException(
      'Enter the public address of the sync server, not an internal one.',
    );
  return raw;
}

/**
 * Second, resolution-based half of the SSRF guard (H4b). The string checks
 * above miss encoded literals (`https://2130706433` -> 127.0.0.1,
 * `https://[::ffff:127.0.0.1]` which URL canonicalizes to `::ffff:7f00:1`)
 * and DNS names that point at internal addresses. Every answer must be a
 * public IP; run before each client->server call against the stored URL.
 */
export async function assertSyncUrlResolves(
  raw: string,
  resolve: (host: string) => Promise<{ address: string; family: number }[]> = (
    h,
  ) => lookup(h, { all: true }),
): Promise<void> {
  let host: string;
  try {
    host = new URL(raw).hostname.replace(/^\[|\]$/g, '');
  } catch {
    throw new BadRequestException(
      'Enter the server address, e.g. https://orders.example.com',
    );
  }
  if (isIP(host)) return; // literal: the regex rules above already classified it
  // `try { await … }` and not `resolve(host).catch(…)`: a resolver that
  // throws synchronously rejects before .catch is attached, so the raw error
  // escaped the guard and leaked resolver internals to the caller.
  let addresses: { address: string; family: number }[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new BadRequestException('Could not resolve the server address');
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))
    throw new BadRequestException(
      'The server address must be public; internal addresses are not allowed.',
    );
}
