import { GatewayError } from './adapter';

export interface HttpOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

/**
 * One place for outbound calls: bounded time, no redirects followed (a
 * redirect would resend credentials elsewhere) and error text that never
 * echoes a request header or body, so a secret cannot reach logs or the UI.
 */
export async function gatewayFetch<T>(
  url: string,
  opts: HttpOptions = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers: opts.headers,
      body: opts.body,
      redirect: 'error',
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
  } catch {
    throw new GatewayError('The payment provider could not be reached');
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const message =
      providerMessage(json) ?? `The provider answered HTTP ${res.status}`;
    // A rate limit or a server error says nothing about whether the request
    // was processed: the provider may have taken the money/refund before the
    // connection broke. Per the adapter contract, only a *definite* rejection
    // carries a status; ambiguous answers must not let callers finalise a
    // failure and release a refund hold that is still needed.
    if (res.status === 429 || res.status >= 500) {
      throw new GatewayError(message);
    }
    throw new GatewayError(message, res.status);
  }
  return json as T;
}

interface ProviderErrorShape {
  error?: { description?: unknown; message?: unknown };
  message?: unknown;
  // PAYONE E-Payment API: errors[] with a human-readable id and a message
  // that may repeat it (e.g. ACCESS_TO_MERCHANT_NOT_ALLOWED, HTTP 403).
  // SumUp answers validation failures with an OBJECT instead of an array:
  //   {"errors":{"return_url":["must be a valid URL"]}}
  //   {"errors":{"detail":"The device is offline.","type":"READER_OFFLINE"}}
  errors?: { message?: unknown; id?: unknown }[] | ProviderFieldErrors;
}

/** SumUp's validation/state error object: field name -> list of reasons. */
interface ProviderFieldErrors {
  detail?: unknown;
  type?: unknown;
  [field: string]: unknown;
}

/**
 * Turns SumUp's error object into readable text. Without this the caller only
 * sees "HTTP 422" and cannot tell a wrong return_url from an offline reader.
 * `detail` wins where present (READER_BUSY, READER_OFFLINE), otherwise up to
 * three `field: reason` pairs are joined.
 */
function fieldErrorText(e: ProviderFieldErrors): string | null {
  if (typeof e.detail === 'string' && e.detail.trim()) return e.detail;
  const parts: string[] = [];
  for (const [field, reasons] of Object.entries(e)) {
    if (field === 'type' || field === 'detail') continue;
    const list = Array.isArray(reasons) ? reasons : [reasons];
    for (const reason of list) {
      if (typeof reason === 'string' && reason.trim())
        parts.push(`${field}: ${reason}`);
    }
    if (parts.length >= 3) break;
  }
  return parts.length ? parts.join(', ') : null;
}

function providerMessage(json: unknown): string | null {
  const j = (json ?? {}) as ProviderErrorShape;
  const raw = j.errors;
  const first = Array.isArray(raw) ? raw[0] : undefined;
  const payone =
    typeof first?.message === 'string' && first.message.trim()
      ? first.message
      : first?.id;
  const fieldErrors =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? fieldErrorText(raw)
      : null;
  const m =
    j.error?.description ?? // Razorpay
    j.error?.message ?? // Stripe
    (typeof payone === 'string' ? payone : null) ?? // PAYONE E-Payment API
    fieldErrors ?? // SumUp validation errors
    j.message; // Cashfree
  return typeof m === 'string' ? m.slice(0, 200) : null;
}

export function basicAuth(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
}
