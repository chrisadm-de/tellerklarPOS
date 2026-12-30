import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';

export interface VersionInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  // A newer release exists on GitHub but CI hasn't published its image yet.
  building: boolean;
  // The GHCR manifest check could not answer (network, rate limit, outage).
  // Distinct from building: nothing is known about the image, so neither
  // "update available" nor "up to date" is a claim this endpoint can make (C15).
  imageUnverified?: boolean;
  releaseUrl: string | null;
  checkedAt: string;
}

const GITHUB_REPO = 'chrisadm-de/tellerklarPOS';
// Avoid hammering GitHub's unauthenticated rate limit (60 req/hr per IP,
// shared across every self-hosted install behind the same egress IP in the
// worst case) — a check this infrequent is still fast enough to surface a
// new release the same day it ships. Same TTL as Submify/Zulivio's own
// update checkers, for consistency across the three products.
const CACHE_TTL_MS = 60 * 60 * 1000;
// A release whose image is still being built flips to "available" within
// minutes — don't let that state sit in the cache for the full hour.
const BUILDING_CACHE_TTL_MS = 60 * 1000;

@Injectable()
export class UpdateService {
  private readonly logger = new Logger(UpdateService.name);
  private cache: VersionInfo | null = null;
  private cacheExpiresAt = 0;

  async checkForUpdate(): Promise<VersionInfo> {
    if (this.cache && Date.now() < this.cacheExpiresAt) {
      return this.cache;
    }

    const currentVersion = (process.env.APP_VERSION ?? '').trim() || 'dev';
    let latestVersion: string | null = null;
    try {
      latestVersion = await this.fetchLatestTag();
    } catch (err) {
      this.logger.warn(
        `update check failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // The updater can only ever move a container whose current reference is
    // comparable: a pinned tag (x.y.z) or a digest. A "dev" build from a local
    // `up --build` and CasaOS ":edge" installs are not comparable (parseSemver
    // would read "edge" as 0.0.0), so a release would look newer while it is
    // actually the same commit or older — and the updater refuses the
    // un-pinned conversion anyway (see updater/server.js isPinned()). Offer the
    // button only when an updater is wired AND the running version is a
    // x.y.z release tag.
    const currentIsPinned = /^\d+\.\d+\.\d+$/.test(currentVersion);
    const hasUpdater = !!process.env.UPDATER_URL;
    // C15: three states, not two. `imageTagExists` returns null when it cannot
    // tell (GHCR unreachable, rate-limited, 5xx). Treating that as "exists"
    // claimed an update was ready to install when nothing had been confirmed;
    // collapsing it into `building` would claim the opposite. Unknown is its own
    // answer: the button is not offered, and the UI says it could not check —
    // the updater would fail on a missing image anyway, so offering it is worse
    // than waiting a minute.
    let imageStatus: 'published' | 'building' | 'unknown' = 'published';
    if (latestVersion && hasUpdater && currentIsPinned) {
      const exists = await this.imageTagExists(latestVersion);
      imageStatus =
        exists === true
          ? 'published'
          : exists === false
            ? 'building'
            : 'unknown';
    }

    const newer =
      latestVersion !== null &&
      hasUpdater &&
      currentIsPinned &&
      isNewer(latestVersion, currentVersion);
    const info: VersionInfo = {
      currentVersion,
      latestVersion,
      updateAvailable: newer && imageStatus === 'published',
      building: newer && imageStatus === 'building',
      imageUnverified: newer && imageStatus === 'unknown',
      releaseUrl: latestVersion
        ? `https://github.com/${GITHUB_REPO}/releases/tag/${latestVersion}`
        : null,
      checkedAt: new Date().toISOString(),
    };
    this.cache = info;
    this.cacheExpiresAt =
      Date.now() +
      (info.building || latestVersion === null
        ? BUILDING_CACHE_TTL_MS
        : CACHE_TTL_MS);
    return info;
  }

  // Hands the update to the `updater` sidecar container (updater/server.js),
  // same design as nodedr-pos. A container can't safely replace itself, and
  // giving this API the Docker socket would be far more privilege than a POS
  // backend should hold — the sidecar is reachable only on the internal
  // Docker network, only with UPDATER_TOKEN, and only ever swaps the image
  // tag of the two app containers it is told to manage. It answers 202 right
  // away and carries on in the background (restarting this very container).
  async applyUpdate(): Promise<{ status: string; message: string }> {
    const base = (process.env.UPDATER_URL ?? '').trim().replace(/\/$/, '');
    if (!base) {
      throw new BadRequestException(
        'This install has no updater. Update the app the way you installed it.',
      );
    }
    this.cache = null; // force a fresh look at the latest version
    const info = await this.checkForUpdate();
    if (!info.updateAvailable || !info.latestVersion) {
      throw new ConflictException('You are already on the latest version');
    }

    let res: Response;
    try {
      res = await fetch(`${base}/v1/update`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.UPDATER_TOKEN ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: info.latestVersion.replace(/^v/i, ''),
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      throw new InternalServerErrorException(
        `could not reach the updater: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new InternalServerErrorException(
        `updater refused: ${body.error ?? res.status}`,
      );
    }

    return {
      status: 'update started',
      message:
        'The application is updating and will restart shortly. This page will reload when it is back.',
    };
  }

  // What the updater is doing right now, so the UI can surface a failure
  // (e.g. no internet to pull images) instead of waiting forever.
  async getProgress(): Promise<{
    state: string;
    step?: string | null;
    error?: string | null;
  }> {
    const base = (process.env.UPDATER_URL ?? '').trim().replace(/\/$/, '');
    if (!base) return { state: 'unavailable' };
    try {
      const res = await fetch(`${base}/v1/status`, {
        headers: { Authorization: `Bearer ${process.env.UPDATER_TOKEN ?? ''}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { state: 'unknown' };
      return (await res.json()) as {
        state: string;
        step?: string | null;
        error?: string | null;
      };
    } catch {
      return { state: 'unknown' };
    }
  }

  // CI publishes the image shortly after a tag appears; updating inside that
  // window would pull nothing. Anonymous GHCR manifest check — anything other
  // than a clear 404 means "can't tell", and the tag is trusted.
  private async imageTagExists(tag: string): Promise<boolean | null> {
    // Both containers are replaced by an update, so both tags must exist.
    const repos = [
      'chrisadm-de/tellerklar-backend',
      'chrisadm-de/tellerklar-web',
    ];
    const version = tag.replace(/^v/i, '');
    let missing = false;
    let unknown = false;
    for (const repo of repos) {
      const result = await this.repoTagExists(repo, version);
      if (result === false) missing = true;
      if (result === null) unknown = true;
    }
    if (missing) return false;
    return unknown ? null : true;
  }

  private async repoTagExists(
    repo: string,
    version: string,
  ): Promise<boolean | null> {
    try {
      const tokRes = await fetch(
        `https://ghcr.io/token?scope=repository:${repo}:pull`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (!tokRes.ok) return null;
      const { token } = (await tokRes.json()) as { token: string };
      const res = await fetch(
        `https://ghcr.io/v2/${repo}/manifests/${version}`,
        {
          method: 'HEAD',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept:
              'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
          },
          signal: AbortSignal.timeout(6000),
        },
      );
      if (res.status === 404) return false;
      return res.ok ? true : null;
    } catch {
      return null;
    }
  }

  private async fetchLatestTag(): Promise<string | null> {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/tags?per_page=1`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'tellerklar-update-check',
        },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) return null;
    const tags = (await res.json()) as Array<{ name: string }>;
    return tags[0]?.name ?? null;
  }
}

function parseSemver(v: string): [number, number, number] {
  const parts = v
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function isNewer(latest: string, current: string): boolean {
  const [la, lb, lc] = parseSemver(latest);
  const [ca, cb, cc] = parseSemver(current);
  if (la !== ca) return la > ca;
  if (lb !== cb) return lb > cb;
  return lc > cc;
}
