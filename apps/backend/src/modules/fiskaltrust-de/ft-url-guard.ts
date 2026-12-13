import { BadRequestException } from '@nestjs/common';
import { resolveWebhookTarget } from '../webhooks/net-guard';

export interface FtUrlLike {
  mode: string;
  baseUrl: string;
}

/**
 * Guards the fiskaltrust base URL against SSRF.
 *
 * CLOUD talks to fiskaltrust's public API and the stored CashBox accesstoken
 * is sent as a header on every POST — a settings.manage holder must not be
 * able to point that URL at internal services (metadata endpoints, the
 * database, other containers). The URL is therefore resolved and every
 * answer must be a public address, https only; the check runs again before
 * each outbound call in case the stored row was tampered with after saving.
 *
 * BYODC intentionally points at the operator's own on-prem middleware
 * (typically a LAN address, http) — that is the deployment model, so the
 * private-network rules do not apply there.
 */
export async function assertFtUrl(
  cfg: FtUrlLike,
  resolve: (host: string) => Promise<{ address: string; family: number }[]> = (
    h,
  ) => import('node:dns/promises').then((dns) => dns.lookup(h, { all: true })),
): Promise<void> {
  if (cfg.mode.toLowerCase() !== 'cloud') return;
  try {
    await resolveWebhookTarget(
      cfg.baseUrl,
      { allowPrivate: false, allowInsecure: false },
      resolve,
    );
  } catch (err) {
    throw new BadRequestException(
      `Die fiskaltrust-URL muss auf einen öffentlichen https-Host zeigen: ${
        err instanceof Error ? err.message : 'ungültige URL'
      }`,
    );
  }
}
