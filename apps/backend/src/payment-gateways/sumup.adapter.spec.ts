import { sumupAdapter } from './adapters/sumup.adapter';
import { BUILTIN_CATALOG } from './catalog-data';
import { getAdapter } from './adapters/registry';

const ctx = (creds: Record<string, string>) => ({
  mode: 'TEST' as const,
  credentials: creds,
});

const creds = {
  merchantCode: 'MH4H92C7',
  apiKey: 'sup_sk_test-key',
  readerId: 'rdr_virtual-1',
};

const ok = (body: unknown) =>
  jest
    .spyOn(global, 'fetch')
    // A fresh Response per call: a pending-checkout test reads the body
    // twice (URL probe + call), and a single Response can only be read once.
    .mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status: 200 })),
    );

const respond = (status: number, body: unknown = {}) =>
  jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

afterEach(() => jest.restoreAllMocks());

/** The transaction SumUp reports once a checkout succeeded. */
const txBody = {
  id: '6b425463-3e1b-431d-83fa-1e51c2925e99',
  transaction_code: 'TEENSK4W2K',
  amount: 24.0,
  currency: 'EUR',
  status: 'SUCCESSFUL',
  timestamp: '2026-12-26T17:40:00.000Z',
  auth_code: '053201',
  client_transaction_id: 'ct_9',
  entry_mode: 'CONTACTLESS_CHIP',
  card: { last_4_digits: '3456', type: 'GIROCARD' },
};

describe('SumUp adapter', () => {
  it('is registered and seeded for the Solo availability list', () => {
    expect(getAdapter('sumup')).toBe(sumupAdapter);
    const entry = BUILTIN_CATALOG.find((e) => e.key === 'sumup');
    expect(entry).toBeDefined();
    expect(entry?.adapter).toBe('sumup');
    // Germany must be present: the Solo reader serves the whole EU market.
    expect(entry?.countries).toContain('DE');
    expect(entry?.countries).toContain('AT');
    expect(entry?.countries).toContain('CH');
  });

  it('talks to one host for TEST and LIVE — the API key decides the mode', async () => {
    const fetchSpy = ok({ data: { status: 'ONLINE', state: 'IDLE' } });
    await sumupAdapter.testConnection(ctx(creds));
    expect(fetchSpy.mock.calls[0][0]).toMatch(/^https:\/\/api\.sumup\.com/);
    jest.restoreAllMocks();
    const live = ok({ data: { status: 'ONLINE', state: 'IDLE' } });
    await sumupAdapter.testConnection({
      mode: 'LIVE',
      credentials: creds,
    });
    expect(live.mock.calls[0][0]).toMatch(/^https:\/\/api\.sumup\.com/);
  });

  describe('testConnection', () => {
    it('confirms key + merchant + reader through the device status', async () => {
      ok({ data: { status: 'ONLINE', state: 'IDLE', battery_level: 87.5 } });
      const r = await sumupAdapter.testConnection(ctx(creds));
      expect(r.ok).toBe(true);
      expect(r.message).toContain('ONLINE');
    });

    it('surfaces the provider reason on bad credentials', async () => {
      respond(401, {
        type: 'https://developer.sumup.com/problem/unauthorized',
        title: 'UNAUTHORIZED',
        status: 401,
        detail: 'invalid api key',
      });
      await expect(
        sumupAdapter.testConnection(ctx(creds)),
      ).resolves.toMatchObject({ ok: false });
    });

    it('fails with a readable message when the merchant code is missing', async () => {
      // merchant() throws before any fetch: no URL can be built.
      const fetchSpy = jest.spyOn(global, 'fetch');
      await expect(
        sumupAdapter.testConnection({
          mode: 'TEST',
          credentials: { ...creds, merchantCode: '' },
        }),
      ).resolves.toMatchObject({ ok: false });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('createPayment', () => {
    const call = () =>
      sumupAdapter.createPayment(ctx(creds), {
        amountMinor: 2400,
        currency: 'EUR',
        reference: 'gp_9',
        description: 'Bon 12',
        returnUrl: 'https://pos.example.com/pay/return',
        notifyUrl:
          'https://pos.example.com/api/v1/payment-gateways/webhook/resto/sumup/TEST',
      });

    it('starts the checkout on the named reader with minor units', async () => {
      const fetchSpy = ok({
        data: { checkout_id: 'co_42', client_transaction_id: 'ct_42' },
      });
      await call();
      const url = new URL(fetchSpy.mock.calls[0][0] as string);
      expect(url.pathname).toBe(
        `/v0.1/merchants/${creds.merchantCode}/readers/${creds.readerId}/checkout`,
      );
      const headers = (fetchSpy.mock.calls[0][1] as RequestInit)
        .headers as Record<string, string>;
      // Bearer key, no signature scheme.
      expect(headers.Authorization).toBe(`Bearer ${creds.apiKey}`);
      const body = JSON.parse(
        (fetchSpy.mock.calls[0][1] as RequestInit).body as string,
      ) as {
        total_amount: { currency: string; value: number };
        description?: string;
        return_url?: string;
        affiliate?: unknown;
      };
      expect(body.total_amount).toEqual({ currency: 'EUR', value: 2400 });
      // No affiliate object at all: SumUp requires app_id AND a registered
      // affiliate `key` whenever the object is present, so a half-filled one
      // is rejected with 422 instead of being ignored.
      expect(body.affiliate).toBeUndefined();
      // The notify URL is the per-request webhook target.
      expect(body.return_url).toContain('/webhook/resto/sumup/TEST');
    });

    it('reads the checkout id out of the data wrapper SumUp returns', async () => {
      // Real 201 body shape (developer.sumup.com/api/readers/create-checkout):
      // { "data": { "checkout_id": ..., "client_transaction_id": ... } }
      ok({ data: { client_transaction_id: 'ct_42' } });
      await expect(call()).resolves.toEqual({
        providerRef: 'ct_42',
        checkoutUrl: '',
      });
    });

    it('throws when SumUp returns no checkout id', async () => {
      // An empty data object is what a silently failed request looks like.
      ok({ data: {} });
      await expect(call()).rejects.toThrow(/no checkout id/);
    });

    it('omits return_url when the notify URL is not HTTPS', async () => {
      // SumUp rejects a non-https return_url with 422 ("must be a valid
      // URL"). Without PUBLIC_BASE_URL the service falls back to
      // http://localhost:1995, so the field must be left out — polling still
      // settles the bill, a webhook is only an accelerator.
      const fetchSpy = ok({ data: { client_transaction_id: 'ct_43' } });
      await sumupAdapter.createPayment(ctx(creds), {
        amountMinor: 1200,
        currency: 'EUR',
        reference: 'gp_10',
        description: 'Bon 13',
        returnUrl: 'http://localhost:1995/pay/return',
        notifyUrl:
          'http://localhost:1995/api/v1/payment-gateways/webhook/r/sumup/TEST',
      });
      const body = JSON.parse(
        (fetchSpy.mock.calls[0][1] as RequestInit).body as string,
      ) as Record<string, unknown>;
      expect('return_url' in body).toBe(false);
      // The amount is still sent: only the webhook hint is dropped.
      expect(body.total_amount).toEqual({ currency: 'EUR', value: 1200 });
    });
  });

  describe('fetchStatus', () => {
    const call = () => sumupAdapter.fetchStatus(ctx(creds), 'ct_9');

    it('reads the checkout by client_transaction_id and maps the statuses', async () => {
      const fetchSpy = ok({
        data: {
          checkout_id: 'co_9',
          client_transaction_id: 'ct_9',
          status: 'pending',
          total_amount: { currency: 'EUR', value: 2400 },
        },
      });
      await call();
      const url = new URL(fetchSpy.mock.calls[0][0] as string);
      expect(url.pathname).toBe(
        `/v0.1/merchants/${creds.merchantCode}/readers/${creds.readerId}/checkout/ct_9`,
      );
      await expect(call()).resolves.toMatchObject({
        state: 'PENDING',
        paidMinor: 0,
        requestedMinor: 2400,
        cardFunding: null,
        cardTerminal: null,
      });
      // A pending checkout is never followed by a transaction lookup: two
      // calls made two fetches (the URL probe above plus this one), each
      // exactly one.
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('treats successful as PAID and follows it with a transaction lookup', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: {
                checkout_id: 'co_9',
                client_transaction_id: 'ct_9',
                status: 'successful',
                card_type: 'debit',
                total_amount: { currency: 'EUR', value: 2400 },
              },
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(txBody), { status: 200 }),
        );
      await expect(call()).resolves.toEqual({
        state: 'PAID',
        paidMinor: 2400,
        requestedMinor: 2400,
        currency: 'EUR',
        reference: null,
        providerPaymentId: '6b425463-3e1b-431d-83fa-1e51c2925e99',
        cardFunding: 'debit',
        cardTerminal: {
          network: 'girocard',
          description: null,
          last4: '3456',
          authorizationCode: '053201',
          readerId: creds.readerId,
          chargedAt: '2026-12-26T17:40:00.000Z',
        },
      });
      // Second call hits the transaction list by client_transaction_id: the
      // source of providerPaymentId (the SumUp uuid) for later refunds.
      const tUrl = new URL(fetchSpy.mock.calls[1][0] as string);
      expect(tUrl.pathname).toBe(
        `/v2.1/merchants/${creds.merchantCode}/transactions`,
      );
      expect(tUrl.searchParams.get('client_transaction_id')).toBe('ct_9');
    });

    it('keeps a settled checkout PAID even when the transaction lookup fails', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: {
                checkout_id: 'co_9',
                client_transaction_id: 'ct_9',
                status: 'successful',
                total_amount: { currency: 'EUR', value: 2400 },
              },
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response('{}', { status: 500 }));
      await expect(call()).resolves.toMatchObject({ state: 'PAID' });
    });

    it('falls back to the transaction resource when the checkout id answers 404', async () => {
      // providerRef is the client_transaction_id, but the checkout resource is
      // addressed by its own checkout_id. When the two differ, the checkout
      // lookup answers 404 although the charge exists — the transaction
      // resource (keyed by client_transaction_id) is the way in.
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('{}', { status: 404 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              ...txBody,
              // The transaction reports MAJOR units: 19.00 EUR, not 1900.
              amount: 19.0,
              currency: 'EUR',
            }),
            { status: 200 },
          ),
        );
      const r = await call();
      expect(r.state).toBe('PAID');
      // 19.00 major -> 1900 minor; a raw major value here would fail the
      // service's exact-amount check and flag a correct payment for review.
      expect(r.requestedMinor).toBe(1900);
      expect(r.paidMinor).toBe(1900);
      expect(r.currency).toBe('EUR');
      expect(r.providerPaymentId).toBe('6b425463-3e1b-431d-83fa-1e51c2925e99');
      expect(r.cardTerminal).toMatchObject({
        network: 'girocard',
        last4: '3456',
        authorizationCode: '053201',
      });
    });

    it('stays PENDING when neither the checkout nor the transaction exists yet', async () => {
      // SumUp answers 404 on the transaction until the reader has created it;
      // that is "not settled yet", never "failed".
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        // A fresh Response per call: the adapter reads the body once per
        // request, and a shared Response can only be consumed once.
        .mockImplementation(() =>
          Promise.resolve(new Response('{}', { status: 404 })),
        );
      await expect(call()).resolves.toMatchObject({
        state: 'PENDING',
        paidMinor: 0,
        requestedMinor: 0,
      });
      // Nothing is invented when nothing is known.
      expect(fetchSpy).toHaveBeenCalled();
    });

    it('maps a refunded transaction to PAID so a re-read never un-settles a bill', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('{}', { status: 404 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ ...txBody, status: 'REFUNDED', amount: 24.0 }),
            { status: 200 },
          ),
        );
      await expect(call()).resolves.toMatchObject({
        state: 'PAID',
        requestedMinor: 2400,
      });
    });

    it('propagates an ambiguous failure instead of guessing a state', async () => {
      // A 5xx on the checkout is not proof of anything; the service must keep
      // the row untouched rather than read it as failed.
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('{}', { status: 500 }));
      await expect(call()).rejects.toThrow();
    });

    it('maps failed and cancelled without a transaction lookup', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              checkout_id: 'co_9',
              client_transaction_id: 'ct_9',
              status: 'failed',
              payment_failure_reason: 'declined',
              total_amount: { currency: 'EUR', value: 2400 },
            },
          }),
          { status: 200 },
        ),
      );
      await expect(call()).resolves.toMatchObject({
        state: 'FAILED',
        paidMinor: 0,
      });
      jest.restoreAllMocks();
      ok({
        data: {
          checkout_id: 'co_9',
          client_transaction_id: 'ct_9',
          status: 'cancelled',
          total_amount: { currency: 'EUR', value: 2400 },
        },
      });
      await expect(call()).resolves.toMatchObject({ state: 'EXPIRED' });
    });

    it('carries the raw currency/amount so the service can refuse a mismatch', async () => {
      ok({
        data: {
          checkout_id: 'co_9',
          client_transaction_id: 'ct_9',
          status: 'successful',
          total_amount: { currency: 'USD', value: 999 },
        },
      });
      // Second call: a transaction that does not match either still leaves
      // the checkout figures intact.
      respond(404, {});
      jest.restoreAllMocks();
      ok({
        data: {
          checkout_id: 'co_9',
          client_transaction_id: 'ct_9',
          status: 'successful',
          total_amount: { currency: 'USD', value: 999 },
        },
      });
      const r = await call();
      expect(r.currency).toBe('USD');
      expect(r.paidMinor).toBe(999);
    });
  });

  describe('refund', () => {
    const input = {
      providerPaymentId: '6b425463-3e1b-431d-83fa-1e51c2925e99',
      amountMinor: 700,
      currency: 'EUR',
      reference: 'gr_1',
    };

    it('refunds against the SumUp transaction id with the minor-unit amount', async () => {
      const fetchSpy = ok({});
      await sumupAdapter.refund!(ctx(creds), input);
      const url = new URL(fetchSpy.mock.calls[0][0] as string);
      expect(url.pathname).toBe(
        `/v1.0/merchants/${creds.merchantCode}/payments/${input.providerPaymentId}/refunds`,
      );
      const body = JSON.parse(
        (fetchSpy.mock.calls[0][1] as RequestInit).body as string,
      ) as { amount?: number };
      expect(body.amount).toBe(700);
    });

    it('reports PENDING — SumUp names no refund id in the 201 answer', async () => {
      ok({});
      await expect(sumupAdapter.refund!(ctx(creds), input)).resolves.toEqual({
        providerRefundId: '',
        state: 'PENDING',
      });
    });

    it('throws on a definite rejection (400 problem detail)', async () => {
      respond(400, {
        type: 'https://developer.sumup.com/problem/bad-request',
        title: 'Bad Request',
        status: 400,
        detail: 'amount must be greater than zero',
      });
      await expect(
        sumupAdapter.refund!(ctx(creds), input),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('never retries an ambiguous refund automatically', async () => {
      const fetchSpy = respond(503, {});
      await expect(sumupAdapter.refund!(ctx(creds), input)).rejects.toThrow();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('verifyWebhook', () => {
    const body = JSON.stringify({
      id: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      event_type: 'solo.transaction.updated',
      payload: {
        client_transaction_id: 'ct_9',
        merchant_code: creds.merchantCode,
        status: 'failed',
        failure_reason: 'declined',
      },
      timestamp: '2026-12-26T17:40:00Z',
    });

    it('parses a valid solo event and names the checkout', () => {
      const r = sumupAdapter.verifyWebhook(ctx(creds), {}, body);
      expect(r.eventId).toBe('3fa85f64-5717-4562-b3fc-2c963f66afa6');
      expect(r.providerRef).toBe('ct_9');
    });

    it('accepts any sender — SumUp signs nothing, so re-reading decides', () => {
      // A body sent with no headers at all, or with headers SumUp never
      // defines, must both parse: the webhook never carries proof.
      const r = sumupAdapter.verifyWebhook(
        ctx(creds),
        { 'x-spoofed-signature': 'anything' },
        body,
      );
      expect(r.providerRef).toBe('ct_9');
    });

    it('rejects a body that is not JSON', () => {
      expect(() =>
        sumupAdapter.verifyWebhook(ctx(creds), {}, 'not json'),
      ).toThrow('Webhook body is not valid JSON');
    });

    it('derives the event id from the body hash when the event carries none', () => {
      const b = JSON.stringify({
        event_type: 'solo.transaction.updated',
        payload: { client_transaction_id: 'ct_9' },
      });
      const r = sumupAdapter.verifyWebhook(ctx(creds), {}, b);
      expect(r.eventId).toHaveLength(64);
    });

    it('ignores unknown event types instead of guessing a checkout', () => {
      // New events may appear without notice: only the solo transaction
      // event names a checkout, everything else maps to null.
      const b = JSON.stringify({
        id: 'e2',
        event_type: 'reader.pairing.updated',
        payload: { reader_id: 'rdr_x' },
      });
      const r = sumupAdapter.verifyWebhook(ctx(creds), {}, b);
      expect(r.providerRef).toBeNull();
      expect(r.eventId).toBe('e2');
    });
  });
});
