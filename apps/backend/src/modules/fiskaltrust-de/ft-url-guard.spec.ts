import { assertFtUrl } from './ft-url-guard';

const resolver =
  (map: Record<string, { address: string; family: number }[]>) =>
  // eslint-disable-next-line @typescript-eslint/require-await -- matches the dns lookup signature the guard accepts
  async (h: string) => {
    const r = map[h];
    if (!r) throw new Error('nx');
    return r;
  };

describe('assertFtUrl', () => {
  it('accepts a cloud URL that resolves public', async () => {
    await expect(
      assertFtUrl(
        { mode: 'cloud', baseUrl: 'https://pos-api.fiskaltrust.cloud' },
        resolver({
          'pos-api.fiskaltrust.cloud': [
            { address: '89.202.78.135', family: 4 },
          ],
        }),
      ),
    ).resolves.toBeUndefined();
  });

  it('rejects a cloud URL pointed at a private address', async () => {
    await expect(
      assertFtUrl(
        { mode: 'cloud', baseUrl: 'https://pos-api.fiskaltrust.cloud' },
        resolver({
          'pos-api.fiskaltrust.cloud': [{ address: '10.0.0.5', family: 4 }],
        }),
      ),
    ).rejects.toThrow(/öffentlichen|private|public/i);
  });

  it('rejects a cloud URL to the loopback literal', async () => {
    await expect(
      assertFtUrl({ mode: 'cloud', baseUrl: 'https://127.0.0.1' }),
    ).rejects.toThrow();
  });

  it('rejects http:// in cloud mode', async () => {
    await expect(
      assertFtUrl({
        mode: 'cloud',
        baseUrl: 'http://pos-api.fiskaltrust.cloud',
      }),
    ).rejects.toThrow();
  });

  it('does not restrict BYODC: on-prem middleware is LAN/http by design', async () => {
    await expect(
      assertFtUrl({
        mode: 'byodc',
        baseUrl: 'http://fiskaltrust-middleware:80',
      }),
    ).resolves.toBeUndefined();
  });
});
