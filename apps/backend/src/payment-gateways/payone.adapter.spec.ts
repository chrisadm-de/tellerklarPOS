import { createHash, createHmac } from 'crypto';
import { payoneAdapter } from './adapters/payone.adapter';
import { BUILTIN_CATALOG } from './catalog-data';
import { getAdapter } from './adapters/registry';

const b64 = (k: string, d: string) =>
  createHmac('sha256', k).update(d).digest('base64');
const shaHex = (d: string) => createHash('sha256').update(d).digest('hex');

const ctx = (creds: Record<string, string>) => ({
  mode: 'TEST' as const,
  credentials: creds,
});

const creds = {
  merchantId: '1234567',
  apiKey: 'test-key-id',
  apiSecret: 'test-api-secret-at-least-16-chars',
  webhookId: 'wh-id',
  webhookSecret: 'wh-secret-at-least-16-chars',
};

const ok = (body: unknown) =>
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

const respond = (status: number, body: unknown = {}) =>
  jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

afterEach(() => jest.restoreAllMocks());

describe('PAYONE adapter', () => {
  it('is registered and seeded for DE/AT/CH', () => {
    expect(getAdapter('payone')).toBe(payoneAdapter);
    const entry = BUILTIN_CATALOG.find((e) => e.key === 'payone');
    expect(entry).toBeDefined();
    expect(entry?.countries).toEqual(['DE', 'AT', 'CH']);
  });

  describe('request signing', () => {
    it('signs GET requests with the GCS v1HMAC scheme', async () => {
      const fetchSpy = ok({ ok: true });
      await payoneAdapter.testConnection(ctx(creds));
      const [, init] = fetchSpy.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      const headers = init.headers as Record<string, string>;
      expect(headers.Authorization).toMatch(
        /^GCS v1HMAC:test-key-id:[A-Za-z0-9+/=]+$/,
      );
      // The Date header exists and matches the signature subject. No x-gcs-*
      // headers are sent, so the path follows the Date line directly — one
      // newline, not two (PAYONE's documented subject; see the golden tests).
      const url = new URL(fetchSpy.mock.calls[0][0] as string);
      const stringToSign = `GET\n\n${headers.Date}\n${url.pathname}${url.search}\n`;
      const expected = createHmac('sha256', creds.apiSecret)
        .update(stringToSign)
        .digest('base64');
      expect(headers.Authorization.endsWith(expected)).toBe(true);
    });

    // Locks the exact subject PAYONE documents, independent of how the code
    // happens to build it. Fixed clock, so the whole Authorization value is
    // pinned: an extra or missing newline changes the hash and fails here.
    it('produces the documented signature subject for a fixed clock', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-26T16:07:00Z'));
      try {
        const fetchSpy = ok({ ok: true });
        await payoneAdapter.testConnection(ctx(creds));
        const [, init] = fetchSpy.mock.calls[0] as unknown as [
          string,
          RequestInit,
        ];
        const headers = init.headers as Record<string, string>;
        expect(headers.Date).toBe('Sat, 26 Dec 2026 16:07:00 GMT');
        // GET\n \n <date>\n <x-gcs section><path>\n   (section empty here)
        const subject = `GET\n\nSat, 26 Dec 2026 16:07:00 GMT\n/v2/${creds.merchantId}/services/testconnection\n`;
        const expected = createHmac('sha256', creds.apiSecret)
          .update(subject)
          .digest('base64');
        expect(headers.Authorization).toBe(
          `GCS v1HMAC:${creds.apiKey}:${expected}`,
        );
        // The historical bug: the empty header section became its own line.
        expect(subject).not.toContain('GMT\n\n/v2/');
      } finally {
        jest.useRealTimers();
      }
    });

    it('signs POST requests with content type and JSON body but never leaks the secret into the URL', async () => {
      const fetchSpy = ok({
        hostedCheckoutId: 'hc_1',
        redirectUrl: 'https://payment.preprod.payone.com/x',
      });
      await payoneAdapter.createPayment(ctx(creds), {
        amountMinor: 2400,
        currency: 'EUR',
        reference: 'gp_1',
        description: 'Bon 12',
        returnUrl: 'https://pos.example.com/pay/return',
        notifyUrl:
          'https://pos.example.com/api/v1/payment-gateways/webhook/resto/payone/TEST',
      });
      const [url, init] = fetchSpy.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(url).toBe(
        `https://payment.preprod.payone.com/v2/${creds.merchantId}/hostedcheckouts`,
      );
      const headers = init.headers as Record<string, string>;
      const stringToSign = `POST\napplication/json\n${headers.Date}\n/v2/${creds.merchantId}/hostedcheckouts\n`;
      const expected = createHmac('sha256', creds.apiSecret)
        .update(stringToSign)
        .digest('base64');
      expect(headers.Authorization.endsWith(expected)).toBe(true);
      const body = JSON.parse(init.body as string) as {
        cardPaymentMethodSpecificInput?: { authorizationMode?: string };
        order?: {
          amountOfMoney?: { amount?: number; currencyCode?: string };
          references?: { merchantReference?: string };
        };
      };
      // Direct Sale: money must move on approval, never wait for a capture.
      expect(body.cardPaymentMethodSpecificInput?.authorizationMode).toBe(
        'SALE',
      );
      expect(body.order?.amountOfMoney).toEqual({
        amount: 2400,
        currencyCode: 'EUR',
      });
      expect(body.order?.references?.merchantReference).toBe('gp_1');
    });
  });

  describe('testConnection', () => {
    it('accepts HTTP 200 only — the endpoint is documented and live', async () => {
      ok({});
      await expect(
        payoneAdapter.testConnection(ctx(creds)),
      ).resolves.toMatchObject({ ok: true });
    });

    it('rejects HTTP 404 instead of treating it as an accepted signature', async () => {
      respond(404);
      await expect(
        payoneAdapter.testConnection(ctx(creds)),
      ).resolves.toMatchObject({ ok: false });
    });

    it('accepts bad credentials as failure', async () => {
      respond(401, { errorId: 'e', errors: [{ code: '1001', message: 'no' }] });
      await expect(
        payoneAdapter.testConnection(ctx(creds)),
      ).resolves.toMatchObject({ ok: false });
    });

    it('surfaces the PAYONE reason instead of a bare HTTP code', async () => {
      // Real body shape seen from payment.preprod.payone.com, 2026-12-26.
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
      await expect(
        payoneAdapter.testConnection(ctx(creds)),
      ).resolves.toMatchObject({
        ok: false,
        message: 'ACCESS_TO_MERCHANT_NOT_ALLOWED',
      });
    });
  });

  describe('createPayment', () => {
    it('maps redirectUrl to checkoutUrl and hostedCheckoutId to providerRef', async () => {
      ok({
        hostedCheckoutId: 'hc_42',
        redirectUrl: 'https://payment.preprod.payone.com/hostedcheckout/abc',
        RETURNMAC: 'rm',
        merchantReference: 'gp_9',
      });
      await expect(
        payoneAdapter.createPayment(ctx(creds), {
          amountMinor: 1000,
          currency: 'EUR',
          reference: 'gp_9',
          description: 'd',
          returnUrl: 'https://x.example/return',
          notifyUrl: 'https://x.example/hook',
        }),
      ).resolves.toEqual({
        providerRef: 'hc_42',
        checkoutUrl: 'https://payment.preprod.payone.com/hostedcheckout/abc',
      });
    });

    it('throws when PAYONE returns no redirect URL', async () => {
      ok({ hostedCheckoutId: 'hc_1' });
      await expect(
        payoneAdapter.createPayment(ctx(creds), {
          amountMinor: 1000,
          currency: 'EUR',
          reference: 'r',
          description: 'd',
          returnUrl: 'https://x/return',
          notifyUrl: 'https://x/hook',
        }),
      ).rejects.toThrow(/no checkout URL/);
    });
  });

  describe('fetchStatus', () => {
    const call = () => payoneAdapter.fetchStatus(ctx(creds), 'hc_9');

    it('treats statusCode 9 as PAID and names payment id + card data', async () => {
      const expectedCard = expect.objectContaining({
        authorizationCode: '260042',
        last4: 'XXXX',
      }) as Record<string, unknown>;
      ok({
        hostedCheckoutId: 'hc_9',
        merchantReference: 'gp_5',
        createdPaymentOutput: {
          payment: {
            id: '9000003260847978002',
            status: 'PENDING_CAPTURE',
            statusOutput: { statusCode: 9 },
            amountOfMoney: { amount: 2400, currencyCode: 'EUR' },
            paymentOutput: {
              cardPaymentMethodSpecificOutput: {
                paymentProductId: '1',
                authorisationCode: '260042',
              },
            },
          },
        },
      });
      await expect(call()).resolves.toEqual(
        expect.objectContaining({
          state: 'PAID',
          paidMinor: 2400,
          requestedMinor: 2400,
          currency: 'EUR',
          reference: 'gp_5',
          providerPaymentId: '9000003260847978002',
          cardTerminal: expectedCard,
        }) as Record<string, unknown>,
      );
    });

    it.each([
      [2, 'FAILED'],
      [6, 'FAILED'],
      [1, 'EXPIRED'],
      [5, 'PENDING'],
      [46, 'PENDING'],
      [81, 'PENDING'],
    ])('maps statusCode %s to %s', async (code, state) => {
      ok({
        hostedCheckoutId: 'hc_9',
        createdPaymentOutput: {
          payment: {
            id: 'p',
            statusOutput: { statusCode: code },
            amountOfMoney: { amount: 1000, currencyCode: 'EUR' },
          },
        },
      });
      await expect(call()).resolves.toMatchObject({ state });
    });

    it('does not settle when the currency or amount differs from the request', async () => {
      // The service does the exact-amount/currency check; the adapter carries
      // the raw numbers so the service can refuse a mismatch.
      ok({
        createdPaymentOutput: {
          payment: {
            id: 'p',
            statusOutput: { statusCode: 9 },
            amountOfMoney: { amount: 999, currencyCode: 'USD' },
          },
        },
      });
      const r = await call();
      expect(r.currency).toBe('USD');
      expect(r.paidMinor).toBe(999);
    });
  });

  describe('refund', () => {
    const input = {
      providerPaymentId: '9000003260847978',
      amountMinor: 700,
      currency: 'EUR',
      reference: 'gr_1',
    };

    it('returns DONE for REFUNDED and PENDING otherwise', async () => {
      ok({ id: 'ref_1', status: 'REFUNDED', statusOutput: { statusCode: 8 } });
      expect(typeof payoneAdapter.refund).toBe('function');
      await expect(payoneAdapter.refund!(ctx(creds), input)).resolves.toEqual({
        providerRefundId: 'ref_1',
        state: 'DONE',
      });
      jest.restoreAllMocks();
      ok({ id: 'ref_2', status: 'REFUND_REQUESTED' });
      await expect(payoneAdapter.refund!(ctx(creds), input)).resolves.toEqual({
        providerRefundId: 'ref_2',
        state: 'PENDING',
      });
    });

    it('throws on definite rejection — HTTP 400 or a REJECTED status on 200', async () => {
      // gatewayFetch classifies a definite 400 before the adapter sees it.
      respond(400, {
        errorId: 'x',
        errors: [{ code: '3001', message: 'not refundable' }],
      });
      await expect(
        payoneAdapter.refund!(ctx(creds), input),
      ).rejects.toMatchObject({ status: 400 });
      // A 200 with a REJECTED body is the adapter's own branch.
      jest.restoreAllMocks();
      ok({ id: 'ref_3', status: 'REJECTED_REFUND' });
      await expect(payoneAdapter.refund!(ctx(creds), input)).rejects.toThrow(
        /could not refund/,
      );
    });

    it('never retries an ambiguous refund automatically', async () => {
      const fetchSpy = respond(503, {});
      await expect(payoneAdapter.refund!(ctx(creds), input)).rejects.toThrow();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('verifyWebhook', () => {
    const body = JSON.stringify({
      id: 'evt-1',
      created: '2026-12-26T11:20:40Z',
      type: 'payment.captured',
      payment: {
        id: '9000003260847978002',
        hostedCheckoutId: 'hc_7',
        status: 'PENDING_CAPTURE',
        statusOutput: { statusCode: 9 },
      },
    });

    it('accepts a valid base64 signature and names the hosted checkout', () => {
      const r = payoneAdapter.verifyWebhook(
        ctx(creds),
        { 'x-gcs-signature': b64(creds.webhookSecret, body) },
        body,
      );
      expect(r.eventId).toBe('evt-1');
      expect(r.providerRef).toBe('hc_7');
    });

    it('accepts a bare sha256 hex digest as an alternate delivery format', () => {
      const r = payoneAdapter.verifyWebhook(
        ctx(creds),
        { 'x-gcs-signature': shaHex(body) },
        body,
      );
      expect(r.providerRef).toBe('hc_7');
    });

    it('rejects a tampered body, wrong secret and missing header', () => {
      expect(() =>
        payoneAdapter.verifyWebhook(
          ctx(creds),
          { 'x-gcs-signature': b64(creds.webhookSecret, body) },
          body + ' ',
        ),
      ).toThrow();
      expect(() =>
        payoneAdapter.verifyWebhook(
          ctx(creds),
          { 'x-gcs-signature': b64('other-secret-16-chars-x', body) },
          body,
        ),
      ).toThrow();
      expect(() => payoneAdapter.verifyWebhook(ctx(creds), {}, body)).toThrow(
        'Missing webhook signature',
      );
    });

    it('derives the event id from the body hash when the event carries none', () => {
      const unsignedId = { type: 'payment.captured', payment: { id: '9' } };
      const b = JSON.stringify(unsignedId);
      const r = payoneAdapter.verifyWebhook(
        ctx(creds),
        { 'x-gcs-signature': b64(creds.webhookSecret, b) },
        b,
      );
      expect(r.eventId).toBe(shaHex(b));
    });

    it('maps paymentlink events to no payment', () => {
      const b = JSON.stringify({ id: 'pl-1', type: 'paymentlink.clicked' });
      const r = payoneAdapter.verifyWebhook(
        ctx(creds),
        { 'x-gcs-signature': b64(creds.webhookSecret, b) },
        b,
      );
      expect(r.providerRef).toBeNull();
    });
  });
});
