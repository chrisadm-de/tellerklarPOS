// SumUp Solo reader via the SumUp Cloud API (terminal payments). The server
// starts a checkout on a named reader; the reader collects the card (NFC or
// chip) and the same API key is polled for the outcome. Docs:
//   https://developer.sumup.com/terminal-payments/cloud-api/
//   https://developer.sumup.com/api/readers/  (checkout + reader status)
//   https://developer.sumup.com/api/transactions/  (card data, refunds)
// Test and live share the same host (api.sumup.com); the API key decides the
// mode, so the sandbox merchant's key is used for TEST.
import { createHash } from 'crypto';
import {
  GatewayError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type GatewayContext,
  type PaymentGatewayAdapter,
  type RefundInput,
  type RefundResult,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { gatewayFetch } from './http';
import { toMinor } from '../money';

const API = 'https://api.sumup.com';

const auth = (c: GatewayContext) => ({
  Authorization: `Bearer ${c.credentials.apiKey}`,
});

// The merchant code is stored as `merchantCode` (SumUp shows it as e.g.
// MH4H92C7 at me.sumup.com); a missing value must fail with a readable error.
const merchant = (c: GatewayContext) => {
  const v = c.credentials.merchantCode;
  if (!v) throw new GatewayError('No SumUp merchant code is configured');
  return encodeURIComponent(v);
};

interface DeviceStatus {
  data?: { status?: string; state?: string; battery_level?: number };
}

interface CreateCheckoutData {
  checkout_id?: string;
  client_transaction_id?: string;
}

interface ReaderCheckout {
  checkout_id?: string;
  client_transaction_id?: string;
  status?: 'pending' | 'successful' | 'failed' | 'cancelled';
  payment_failure_reason?: string | null;
  card_type?: 'credit' | 'debit' | null;
  total_amount?: { currency?: string; value?: number };
  reader_serial_number?: string;
  valid_until?: string | null;
}

interface SumUpTransaction {
  id?: string;
  transaction_code?: string;
  amount?: number; // major units
  currency?: string;
  status?: string;
  timestamp?: string;
  auth_code?: string | null;
  foreign_transaction_id?: string | null;
  client_transaction_id?: string | null;
  entry_mode?: string | null;
  card?: {
    last_4_digits?: string;
    type?: string | null; // CardType enum, e.g. GIROCARD, VISA, MASTERCARD
  } | null;
}

/** SumUp checkout status → the four states our settlement logic understands. */
function stateOf(s: ReaderCheckout['status']): RemoteStatus['state'] {
  if (s === 'successful') return 'PAID';
  if (s === 'failed') return 'FAILED';
  if (s === 'cancelled') return 'EXPIRED';
  return 'PENDING';
}

/**
 * The transaction resource's own status vocabulary
 * (SUCCESSFUL / FAILED / CANCELLED / PENDING / REFUNDED). A refunded charge was
 * paid and settled earlier, so it still maps to PAID: re-reading it must never
 * un-settle a bill.
 */
function transactionStateOf(s: string | undefined): RemoteStatus['state'] {
  if (s === 'SUCCESSFUL' || s === 'REFUNDED') return 'PAID';
  if (s === 'FAILED') return 'FAILED';
  if (s === 'CANCELLED') return 'EXPIRED';
  return 'PENDING';
}

/**
 * The Cloud API checkout response carries card_type (credit/debit) for the
 * charge, but the four PAN digits and the auth code live on the
 * transaction resource, not the checkout. Only a successful checkout is
 * worth a second call; a pending one must not be followed.
 */
function terminalDetails(
  tx: SumUpTransaction | null,
  checkout: ReaderCheckout | null,
  readerId: string | null,
): RemoteStatus['cardTerminal'] {
  if (!tx?.card) return null;
  return {
    network: (tx.card.type ?? 'CARD').toLowerCase(),
    description: null,
    last4: String(tx.card.last_4_digits ?? '').padStart(4, 'X'),
    authorizationCode: tx.auth_code ?? null,
    readerId: readerId ?? checkout?.reader_serial_number ?? null,
    chargedAt: tx.timestamp ?? null,
  };
}

/**
 * One transaction lookup by our client_transaction_id, which is what the 201
 * Create Checkout body guarantees. SumUp answers 404 while the reader has not
 * created the transaction yet — that means "not settled yet", never "failed",
 * so it returns null and the caller reports PENDING.
 */
async function fetchTransaction(
  ctx: GatewayContext,
  providerRef: string,
): Promise<SumUpTransaction | null> {
  const mc = merchant(ctx);
  try {
    return await gatewayFetch<SumUpTransaction>(
      `${API}/v2.1/merchants/${mc}/transactions?client_transaction_id=${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx) },
    );
  } catch (e) {
    // A 404 is a real answer (no such transaction yet). Anything else — a
    // timeout, a 5xx, a rate limit — says nothing about the payment and must
    // stay ambiguous, so it propagates and the service keeps the row as is.
    if ((e as GatewayError).status === 404) return null;
    throw e;
  }
}

/** Nothing is known about the charge yet: no amount, and never a settlement. */
function pendingRemote(): RemoteStatus {
  return {
    state: 'PENDING',
    paidMinor: 0,
    requestedMinor: 0,
    currency: '',
    reference: null,
    providerPaymentId: null,
    cardFunding: null,
    cardTerminal: null,
  };
}

export const sumupAdapter: PaymentGatewayAdapter = {
  key: 'sumup',
  name: 'SumUp',
  docsUrl: 'https://developer.sumup.com/terminal-payments/cloud-api/',
  integration: 'SumUp Cloud API: checkout started on a Solo reader',
  limitations: [
    'Needs a SumUp merchant account with a Solo reader paired to it (pairing code once per device; the reader id is stored here).',
    'Solo only: no chip insertion on Tap to Pay, and no offline transactions through this API surface.',
    'The Cloud API carries the checkout status (credit/debit card_type) but the PAN digits and authorisation code are on the transaction resource, so a successful checkout is followed by a transaction lookup.',
    'SumUp sends no webhook signature: any sender that knows the notify URL can POST a payload. Verify only that the body parses and then always re-read the checkout server-side; the outcome never rides on the webhook.',
    'Refunds need the SumUp transaction id (from the transaction lookup), not the checkout client_transaction_id.',
  ],
  fields: [
    {
      key: 'merchantCode',
      label: 'Merchant code',
      secret: false,
      required: true,
      help: 'me.sumup.com → Profile, e.g. MH4H92C7. Sandbox uses the code of the sandbox merchant account.',
      validate: (v) =>
        /^[A-Z0-9]{6,10}$/i.test(v)
          ? null
          : 'Enter the merchant code as shown in the SumUp dashboard',
    },
    {
      key: 'apiKey',
      label: 'API key',
      secret: true,
      required: true,
      help: 'me.sumup.com → Developers → API keys; a key starts with sup_sk_. TEST and LIVE each have their own key on the same host.',
      validate: (v) =>
        v.startsWith('sup_sk_') ? null : 'A SumUp API key starts with sup_sk_',
    },
    {
      key: 'readerId',
      label: 'Reader ID',
      secret: false,
      required: true,
      help: 'The connected Solo reader. Pair it once: reader screen → Connections → API → Connect, then POST /v0.1/merchants/{mc}/readers with the pairing code. For tests use the virtual reader at virtual-solo.sumup.com.',
      validate: (v) =>
        /^rdr_.+/.test(v) ? null : 'A reader ID starts with rdr_',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      const mc = merchant(ctx);
      // A reader lookup answers with ONLINE/OFFLINE and its state; only a
      // 200 with a device payload proves the key + merchant + reader pair.
      const r = await gatewayFetch<DeviceStatus>(
        `${API}/v0.1/merchants/${mc}/readers/${encodeURIComponent(ctx.credentials.readerId)}/status`,
        { headers: auth(ctx) },
      );
      const d = r.data ?? {};
      return {
        ok: true,
        message: `Reader is ${d.status ?? 'unknown'} (${d.state ?? 'unknown state'}${d.battery_level != null ? `, ${Math.round(d.battery_level)}% battery` : ''}).`,
      };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const mc = merchant(ctx);
    // SumUp rejects a checkout whose return_url is not HTTPS with 422
    // ("return_url: must be a valid URL"). Without PUBLIC_BASE_URL the service
    // falls back to http://localhost:1995, which is exactly that case. Omit
    // the field then instead of failing: polling works without a webhook, and
    // the payment is confirmed by the server-side status lookup either way.
    const httpsNotify = /^https:\/\//i.test(i.notifyUrl)
      ? i.notifyUrl
      : undefined;
    // No `affiliate` object: SumUp requires BOTH app_id and a registered
    // `key` from the Affiliate Keys page whenever the object is present, so
    // sending only our reference would be rejected with 422. The reference
    // reaches us instead through the id SumUp hands back below.
    const r = await gatewayFetch<{ data?: CreateCheckoutData }>(
      `${API}/v0.1/merchants/${mc}/readers/${encodeURIComponent(ctx.credentials.readerId)}/checkout`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          total_amount: {
            currency: i.currency.toUpperCase(),
            value: i.amountMinor,
          },
          description: i.description.slice(0, 255),
          ...(httpsNotify ? { return_url: httpsNotify } : {}),
        }),
      },
    );
    // The 201 body is wrapped in `data`, and only client_transaction_id is
    // guaranteed there. SumUp echoes the same value in the webhook payload
    // and accepts it as the transaction-lookup key, so it is our providerRef.
    const ref = r.data?.client_transaction_id ?? r.data?.checkout_id;
    if (!ref) throw new GatewayError('SumUp returned no checkout id');
    // No checkout URL exists for a physical reader; the POS watches the
    // payment status instead, exactly like the Stripe Terminal adapter.
    return { providerRef: ref, checkoutUrl: '' };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const mc = merchant(ctx);
    const readerId = encodeURIComponent(ctx.credentials.readerId);
    // The checkout resource is addressed by ITS OWN checkout_id, while
    // providerRef is the client_transaction_id — SumUp documents the two as
    // separate fields ("unique identifier for the checkout" vs "associated
    // with the checkout"). When they differ the checkout lookup answers 404
    // even though the charge exists, so a 404 falls through to the
    // transaction resource instead of leaving the payment stuck at CREATED.
    try {
      const path = `/v0.1/merchants/${mc}/readers/${readerId}/checkout/${encodeURIComponent(providerRef)}`;
      // The GET body is wrapped in `data` (the POST 201 body is too).
      const res = await gatewayFetch<{ data?: ReaderCheckout }>(
        `${API}${path}`,
        { headers: auth(ctx) },
      );
      const s = res.data ?? {};
      const state = stateOf(s.status);
      const requested = s.total_amount?.value ?? 0;
      const status: RemoteStatus = {
        state,
        paidMinor: state === 'PAID' ? requested : 0,
        requestedMinor: requested,
        currency: (s.total_amount?.currency ?? '').toUpperCase(),
        reference: null,
        providerPaymentId: null,
        // The checkout carries credit/debit; the transaction's card.type is
        // the scheme, so funding can only come from here.
        cardFunding: s.card_type ?? null,
        cardTerminal: null,
      };
      // Only a successful checkout is worth a second call: the transaction
      // resource carries the PAN digits, the CardType and the auth code.
      if (state === 'PAID') {
        // Enrichment only — the checkout already decided that money moved.
        // A failure here must never un-settle the bill, so it is swallowed
        // and the payment stays PAID without card lines (see limitations).
        try {
          const tx = await fetchTransaction(ctx, providerRef);
          if (tx) {
            status.providerPaymentId = tx.id ?? null;
            status.cardTerminal = terminalDetails(
              tx,
              s,
              ctx.credentials.readerId,
            );
          }
        } catch {
          // Left PAID on purpose: a timeout or 5xx on the enrichment lookup
          // says nothing about whether the card charge happened.
        }
      }
      return status;
    } catch (e) {
      // Only a definite 404 means "not addressable by this id". A timeout, a
      // 5xx or a rate limit says nothing about the payment and must stay
      // ambiguous (gatewayFetch drops the status for those).
      if ((e as GatewayError).status !== 404) throw e;
    }
    // The transaction resource is keyed by client_transaction_id, which is
    // exactly our providerRef, so it finds the charge either way.
    const tx = await fetchTransaction(ctx, providerRef);
    if (!tx) return pendingRemote();
    const currency = (tx.currency ?? '').toUpperCase();
    const state = transactionStateOf(tx.status);
    // The transaction reports the amount in MAJOR units (10.1 = EUR 10.10),
    // so it has to go back to minor units before the service compares it.
    const requested = toMinor(tx.amount ?? 0, currency);
    return {
      state,
      paidMinor: state === 'PAID' ? requested : 0,
      requestedMinor: requested,
      currency,
      // Left null on purpose: we send no affiliate reference to SumUp, and a
      // stray value here would trip the service's reference mismatch check.
      reference: null,
      providerPaymentId: tx.id ?? null,
      cardFunding: null,
      cardTerminal: terminalDetails(tx, null, ctx.credentials.readerId),
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const mc = merchant(ctx);
    // The refund is made against the SumUp transaction id (uuid), which the
    // status lookup stored as providerPaymentId. The optional amount makes
    // the refund partial; omitting it asks for a full refund.
    await gatewayFetch(
      `${API}/v1.0/merchants/${mc}/payments/${encodeURIComponent(i.providerPaymentId)}/refunds`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ amount: i.amountMinor }),
      },
    );
    // SumUp answers 201 with an empty body; no refund id is named. A later
    // lookup of the transaction reports whether it has been processed.
    return { providerRefundId: '', state: 'PENDING' };
  },

  // No refund status endpoint exists for the Cloud API refund: the parent
  // transaction's status is the only source. Omitting fetchRefundStatus on
  // purpose: stale refunds stay in the review list with a pointer to the
  // SumUp dashboard.

  /**
   * Parse-only verification. SumUp signs its webhooks with nothing: the
   * documented payload is a bare JSON body and the developer portal's only
   * instruction is to always re-check the payment via the API
   * (developer.sumup.com/online-payments/webhooks). So this function parses
   * the body and names the checkout, and the service's own re-read is the
   * only thing that decides the outcome — a webhook never settles a bill.
   */
  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    // The body must parse; anything else is noise, not an event.
    let ev: {
      id?: string;
      event_type?: string;
      payload?: {
        client_transaction_id?: string;
        merchant_code?: string;
        status?: string;
      };
    };
    try {
      ev = JSON.parse(rawBody) as NonNullable<typeof ev>;
    } catch {
      throw new GatewayError('Webhook body is not valid JSON');
    }
    // Only a solo transaction event names a checkout; anything else is
    // ignored (SumUp may introduce events without notice).
    const isSolo = ev.event_type === 'solo.transaction.updated';
    const providerRef = isSolo
      ? (ev.payload?.client_transaction_id ?? null)
      : null;
    return {
      eventId: ev.id ?? createHash('sha256').update(rawBody).digest('hex'),
      providerRef,
    };
  },
};
