import { GatewayError } from './adapter';
import { gatewayFetch } from './http';

describe('gatewayFetch error classification', () => {
  afterEach(() => jest.restoreAllMocks());

  const respond = (status: number, body?: unknown) =>
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          body === undefined
            ? '{"error":{"message":"provider said no"}}'
            : JSON.stringify(body),
          {
            status,
            headers: { 'content-type': 'application/json' },
          },
        ),
      ),
    );

  it('keeps the status for definite client rejections', async () => {
    respond(400);
    await expect(gatewayFetch('https://provider.test/x')).rejects.toMatchObject(
      {
        status: 400,
        message: 'provider said no',
      },
    );
  });

  it('reads the PAYONE E-Payment error body (errors[0])', async () => {
    respond(403, {
      errorId: 'cc5b39b11a86601372c05e3d19717445',
      errors: [
        {
          code: '9007',
          id: 'ACCESS_TO_MERCHANT_NOT_ALLOWED',
          category: 'DIRECT_PLATFORM_ERROR',
          message: 'ACCESS_TO_MERCHANT_NOT_ALLOWED',
          httpStatusCode: 403,
        },
      ],
      status: 403,
    });
    await expect(gatewayFetch('https://provider.test/x')).rejects.toMatchObject(
      { status: 403, message: 'ACCESS_TO_MERCHANT_NOT_ALLOWED' },
    );
  });

  it('falls back to errors[0].id when PAYONE omits the message', async () => {
    respond(403, { errors: [{ id: 'SOME_FAILURE' }] });
    await expect(gatewayFetch('https://provider.test/x')).rejects.toMatchObject(
      { status: 403, message: 'SOME_FAILURE' },
    );
  });

  it.each([429, 500, 502, 503])(
    'drops the status for HTTP %s because the outcome is unknown',
    async (status) => {
      respond(status);
      expect.assertions(2);
      try {
        await gatewayFetch('https://provider.test/x');
      } catch (e) {
        expect(e).toBeInstanceOf(GatewayError);
        expect((e as GatewayError).status).toBeUndefined();
      }
    },
  );
});
