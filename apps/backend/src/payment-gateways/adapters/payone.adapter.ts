import { createHash, createHmac } from 'crypto';
import { hmacBase64 } from './signature';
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
import { safeEqual } from './signature';

// PAYONE E-Payment API v2 (Hosted Checkout Page). Docs:
//   https://developer.payone.com/en/integration/basic-integration-methods/hosted-checkout-page
//   https://developer.payone.com/en/integration/api-developer-guide/manual-authentication
//   https://developer.payone.com/en/integration/api-developer-guide/webhooks
// Test and production are different hosts, chosen by the mode.
const TEST_API = 'https://payment.preprod.payone.com';
const LIVE_API = 'https://payment.payone.com';
// The Date header participates in the request signature; PAYONE rejects a
// timestamp older than five minutes. Renew inside the retry budget instead.
const MAX_CLOCK_SKEW_FIXES = 3;

const api = (c: GatewayContext) => (c.mode === 'TEST' ? TEST_API : LIVE_API);

/**
 * PAYONE request signing (GCS v1HMAC), per the manual-authentication guide and
 * mirrored by PAYONE's own Node SDK RequestHeaderGenerator:
 *   [method]\n[content-type or empty]\n[date]\n[x-gcs-* headers sorted]\n[path[?query]]\n
 * signed with HMAC-SHA256 over the API secret, base64-encoded, into an
 * Authorization header `GCS v1HMAC:{apiKey}:{signature}`. PAYONE recomputes
 * it; secrets never reach URL, query string or logs.
 */
function signedHeaders(
  c: GatewayContext,
  method: 'GET' | 'POST',
  pathWithQuery: string,
  body?: string,
): Record<string, string> {
  const contentType = body !== undefined ? 'application/json' : '';
  const date = new Date().toUTCString();
  // The x-gcs-* header section is EMPTY for our calls (we send none), and it is
  // concatenated directly onto the path — it is not its own line. Per PAYONE's
  // documented subject a body-less request is
  //   GET\n \n <date>\n /v1/{merchantId}/payments/{paymentId}\n
  // so the path follows the Date line immediately; an extra blank line here
  // produces a signature the platform rejects.
  const gcsHeaders = '';
  const stringToSign = [
    method,
    contentType,
    date,
    `${gcsHeaders}${pathWithQuery}`,
    '',
  ].join('\n');
  const signature = createHmac('sha256', c.credentials.apiSecret)
    .update(stringToSign)
    .digest('base64');
  return {
    ...(body !== undefined ? { 'Content-Type': contentType } : {}),
    // Identical to the header value: the platform compares the exact string.
    Date: date,
    Authorization: `GCS v1HMAC:${c.credentials.apiKey}:${signature}`,
  };
}

/** One POST with renewal of the Date header on a five-minute-window rejection. */
async function payonePost<T>(
  c: GatewayContext,
  path: string,
  payload: unknown,
  attempt = 0,
): Promise<T> {
  const body = JSON.stringify(payload);
  try {
    return await gatewayFetch<T>(`${api(c)}${path}`, {
      method: 'POST',
      headers: signedHeaders(c, 'POST', path, body),
      body,
    });
  } catch (e) {
    const status = (e as GatewayError).status;
    if (status === 401 && attempt < MAX_CLOCK_SKEW_FIXES) {
      // Either the local clock drifted or a queued retry aged out of the
      // signature window; a fresh Date header fixes both without a loop.
      return payonePost(c, path, payload, attempt + 1);
    }
    throw e;
  }
}

async function payoneGet<T>(
  c: GatewayContext,
  path: string,
  attempt = 0,
): Promise<T> {
  try {
    return await gatewayFetch<T>(`${api(c)}${path}`, {
      headers: signedHeaders(c, 'GET', path),
    });
  } catch (e) {
    const status = (e as GatewayError).status;
    if (status === 401 && attempt < MAX_CLOCK_SKEW_FIXES) {
      return payoneGet(c, path, attempt + 1);
    }
    throw e;
  }
}

interface StatusOutput {
  statusCode?: number;
  status?: string;
  isCancellable?: boolean;
  isRefundable?: boolean;
}

/** The checkout's payment, as GetHostedCheckout and webhooks both name it. */
interface CheckoutPayment {
  id?: string;
  status?: string;
  statusOutput?: StatusOutput;
  amountOfMoney?: { amount?: number; currencyCode?: string };
  paymentOutput?: {
    cardPaymentMethodSpecificOutput?: {
      paymentProductId?: string | number;
      authorisationCode?: string;
    } | null;
  };
}

interface HostedCheckoutResponse {
  hostedCheckoutId?: string;
  redirectUrl?: string;
  RETURNMAC?: string;
  merchantReference?: string;
  createdPaymentOutput?: {
    payment?: CheckoutPayment;
  };
}

/**
 * DEBIT vs CREDIT is not part of the documented E-commerce checkout response,
 * so the fiscal payload keeps EC-/Kreditkarte open for PAYONE card payments.
 * Revisit once a live GetPaymentDetails response has been inspected.
 */
const fundingGuess = (): string | null => null;

function terminalDetails(
  p: CheckoutPayment | null | undefined,
  createdIso: string | null,
): RemoteStatus['cardTerminal'] {
  const card = p?.paymentOutput?.cardPaymentMethodSpecificOutput;
  if (!card) return null;
  return {
    network: String(card.paymentProductId ?? 'CARD'),
    description: null,
    // Hosted checkout never shows the PAN: masked digits are absent from the
    // documented E-commerce output, so last4 renders as XXXX on the receipt.
    last4: 'XXXX',
    authorizationCode: card.authorisationCode ?? null,
    readerId: null,
    chargedAt: createdIso,
  };
}

/** Numeric statusCode → the four states our settlement logic understands. */
function stateOf(p: CheckoutPayment | null, statusCode: number | undefined) {
  if (statusCode === 9) return 'PAID' as const; // Payment requested / captured
  if (statusCode === 2 || statusCode === 6 || statusCode === 61)
    return 'FAILED' as const;
  if (statusCode === 1) return 'EXPIRED' as const; // cancelled or session expired
  return 'PENDING' as const; // 0, 5, 46, 50, 81, 91 …
}

export const payoneAdapter: PaymentGatewayAdapter = {
  key: 'payone',
  name: 'PAYONE',
  docsUrl:
    'https://developer.payone.com/en/integration/basic-integration-methods/hosted-checkout-page',
  integration: 'PAYONE-hosted Checkout page (cards, giropay, wallets)',
  limitations: [
    'Live mode needs an activated PAYONE merchant account and an acquiring contract.',
    'Payments run as Direct Sale (authorizationMode SALE); only status 9 settles a bill.',
    'Card network shows as the PAYONE paymentProductId; the masked PAN is not part of the E-commerce checkout response, so the receipt shows XXXX for the last four digits.',
    'Webhook signature verification follows the PAYONE E-Payment scheme (HMAC-SHA256 over the raw body with the webhooks secret) and has not been exercised against a live PAYONE account; every payment is always confirmed by a server-side status lookup first.',
  ],
  fields: [
    {
      key: 'merchantId',
      label: 'Merchant ID (PSPID)',
      secret: false,
      required: true,
      help: 'Merchant Portal → the PSPID shown next to your account (letters or digits, copy it exactly). Test and Live PSPIDs differ.',
    },
    {
      key: 'apiKey',
      label: 'API Key ID',
      secret: false,
      required: true,
      help: 'Merchant Portal → Developer → Payment API → Add API Key.',
      validate: (v) =>
        /^[\x20-\x7e]{6,80}$/.test(v)
          ? null
          : 'Use the API Key ID shown in the Merchant Portal (6-80 printable characters)',
    },
    {
      key: 'apiSecret',
      label: 'Secret API Key',
      secret: true,
      required: true,
      help: 'Shown for 60 seconds after creation. Each pair expires after one year — renew in time.',
      validate: (v, mode) => {
        if (!/[\x21-\x7e]{16,256}/.test(v))
          return 'Enter the base64 Secret API Key exactly as it was shown (a typo breaks every request signature)';
        if (
          process.env.NODE_ENV === 'production' &&
          mode === 'TEST' &&
          v.length < 16
        )
          return 'Too short';
        return null;
      },
    },
    {
      key: 'webhookId',
      label: 'Webhooks ID',
      secret: false,
      required: true,
      help: 'Merchant Portal → Developer → Webhooks → Generate webhooks keys.',
    },
    {
      key: 'webhookSecret',
      label: 'Secret Webhook Key',
      secret: true,
      required: true,
      help: 'Shown for 60 seconds after generation. Used to verify webhook signatures.',
      validate: (v) =>
        v.length >= 16
          ? null
          : 'Enter the Secret Webhook Key exactly as it was shown',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      // services/testconnection is documented and present on both hosts
      // (payment.preprod.payone.com / payment.payone.com); a 200 is the only
      // outcome that confirms the signed request was accepted.
      await payoneGet(
        ctx,
        `/v2/${encodeURIComponent(ctx.credentials.merchantId)}/services/testconnection`,
      );
      return { ok: true, message: 'PAYONE accepted the API credentials.' };
    } catch (e) {
      // Surface the provider's own reason: gatewayFetch already parses the
      // PAYONE error body (errors[0].id, e.g. ACCESS_TO_MERCHANT_NOT_ALLOWED),
      // so a wrong key/pair shows the real cause instead of a bare HTTP code.
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const path = `/v2/${encodeURIComponent(ctx.credentials.merchantId)}/hostedcheckouts`;
    // Direct Sale: the charge is captured at approval, no separate capture —
    // what a restaurant bill needs. SALE falls back to nothing: without the
    // property PAYONE authorises only (statusCode 5) and no money moves.
    const r = await payonePost<HostedCheckoutResponse>(ctx, path, {
      order: {
        amountOfMoney: {
          amount: i.amountMinor,
          currencyCode: i.currency.toUpperCase(),
        },
        references: { merchantReference: i.reference },
      },
      hostedCheckoutSpecificInput: {
        returnUrl: i.returnUrl,
        locale: 'de-DE',
      },
      cardPaymentMethodSpecificInput: { authorizationMode: 'SALE' },
      // Per-request webhook beats the portal's hard-coded URL: this
      // restaurant's endpoint, and only in the mode we created the payment in.
      feedbacks: { webhooksUrls: [i.notifyUrl] },
    });
    if (!r.redirectUrl)
      throw new GatewayError('PAYONE returned no checkout URL');
    if (!r.hostedCheckoutId)
      throw new GatewayError('PAYONE returned no checkout id');
    return { providerRef: r.hostedCheckoutId, checkoutUrl: r.redirectUrl };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const path = `/v2/${encodeURIComponent(ctx.credentials.merchantId)}/hostedcheckouts/${encodeURIComponent(providerRef)}`;
    const s = await payoneGet<HostedCheckoutResponse>(ctx, path);
    const p = s.createdPaymentOutput?.payment ?? null;
    const statusCode = p?.statusOutput?.statusCode;
    const state = stateOf(p, statusCode);
    const requested = p?.amountOfMoney?.amount ?? 0;
    return {
      state,
      paidMinor: state === 'PAID' ? requested : 0,
      requestedMinor: requested,
      currency: (p?.amountOfMoney?.currencyCode ?? '').toUpperCase(),
      reference: s.merchantReference ?? null,
      providerPaymentId: p?.id ?? null,
      cardFunding: fundingGuess(),
      cardTerminal: terminalDetails(p, null),
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const path = `/v2/${encodeURIComponent(
      ctx.credentials.merchantId,
    )}/payments/${encodeURIComponent(i.providerPaymentId)}/refund`;
    const r = await payonePost<{
      id?: string;
      status?: string;
      statusOutput?: StatusOutput;
    }>(ctx, path, {
      amountOfMoney: {
        amount: i.amountMinor,
        currencyCode: i.currency.toUpperCase(),
      },
      references: { merchantReference: `refund-${i.reference}` },
    });
    const status = r.status ?? '';
    if (['REJECTED', 'REJECTED_REFUND'].includes(status)) {
      throw new GatewayError(
        `PAYONE could not refund this payment (${status})`,
        400,
      );
    }
    return {
      providerRefundId: r.id ?? '',
      state: status === 'REFUNDED' ? 'DONE' : 'PENDING',
    };
  },

  // PAYONE E-Payment v2 documents no per-refund status endpoint (the refund
  // state surfaces in the parent payment's status and webhooks). Omitting
  // fetchRefundStatus on purpose: stale refunds stay in the review list with
  // a pointer to the Merchant Portal, instead of a lookup that cannot work.

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const secret = ctx.credentials.webhookSecret;
    if (!secret) throw new GatewayError('Missing webhook secret');
    // PAYONE E-Payment signs the raw body with the Secret Webhook Key
    // (HMAC-SHA256). We accept the raw base64 signature in the documented
    // X-GCS-Signature header OR the bare hex digest, so the exact delivery
    // format can be confirmed against the first sandbox webhook without a
    // code change. Outcome never rides on the webhook: always re-read.
    const sig = headers['x-gcs-signature'] ?? headers['x-signature'];
    const keyId = headers['x-gcs-keyid'];
    if (!sig) {
      throw new GatewayError('Missing webhook signature');
    }
    if (keyId && keyId !== ctx.credentials.webhookId) {
      throw new GatewayError('Webhook key id does not match this gateway');
    }
    const expectedB64 = hmacBase64(secret, rawBody);
    const expectedHex = createHash('sha256').update(rawBody).digest('hex');
    if (!safeEqual(sig, expectedB64) && !safeEqual(sig, expectedHex)) {
      throw new GatewayError('Webhook signature mismatch');
    }
    const ev = JSON.parse(rawBody) as {
      id?: string;
      payment?: { id?: string; hostedCheckoutId?: string };
      paymentId?: string;
      type?: string;
      created?: string;
    };
    // A payment webhook names the payment; paymentlink.* events have none.
    const providerPaymentId = ev.payment?.id ?? ev.paymentId ?? null;
    return {
      eventId: ev.id ?? createHash('sha256').update(rawBody).digest('hex'),
      // The service re-reads the payment by providerRef; pass the payment id
      // so the server-side refresh can find it either way.
      providerRef: ev.payment?.hostedCheckoutId ?? providerPaymentId,
    };
  },
};
