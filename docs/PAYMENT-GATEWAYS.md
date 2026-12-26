# Online payment gateways

Settings → **Payments** lets a restaurant take card / UPI / wallet payments through a
payment provider. The customer pays on the **provider's own hosted page**; TellerKlar
never sees or stores card numbers, CVVs or any card data.

## What works today

| Provider | Countries in the catalog | Integration | Status |
|---|---|---|---|
| Razorpay | IN | Hosted Payment Link + refunds | Implemented. Signature verification, amount checks and settlement logic unit-tested. **Not yet run against a live Razorpay account** (only auth failure was seen against the real API) |
| Stripe | US, GB, ES, DE, AT, CH | Hosted Checkout Session + refunds | Same status |
| Cashfree Payments | IN | Hosted Payment Link | Same status, plus: the webhook body shape is taken from Cashfree's docs (which differ across API versions) and was not exercised live. Confirmation never depends on it: the server always re-reads the link from Cashfree, and the customer return page triggers that re-read too |
| PAYONE | DE, AT, CH | PAYONE-hosted Checkout page | Implemented (adapter, catalog, 23 unit tests): GCS v1HMAC request signing, Direct Sale (authorizationMode SALE), refund support, webhook verification. **Not yet run against a live PAYONE account.** Webhook header/name (`X-GCS-Signature` vs bare digest) is validated against the first sandbox delivery; every payment is confirmed by a server-side status lookup, so a wrong webhook assumption cannot settle a bill by itself |
| PayU, CCAvenue, BillDesk, PayPal/Braintree, PayPal, Square, Adyen, Worldpay, Checkout.com, Redsys, PAYCOMET, PhonePe | listed | none | **Listed for reference only. TellerKlar cannot take payments through them yet** and refuses to store credentials for them |

"Implemented" is not "supported": before relying on a gateway in production, run one Test
payment end to end with your own sandbox account (see *Trying it*).

**Refunds:** Razorpay and Stripe refunds can be sent from TellerKlar (below). Cashfree refunds are made in
Cashfree's dashboard and recorded here as an *Other* refund. Test payments cannot be refunded (no money moved).

## Setup flow

1. **Choose your business country.** Only that country's gateways are shown (up to five).
   This filters the list; it does not decide where you may open an account. Availability,
   merchant approval, payment methods and settlement depend on the provider's current
   rules and your merchant account.
2. **Choose a gateway** (or add a *Custom provider*: a reference entry, or a pointer at one
   of the integrations above for a country not in the catalog).
3. **Enter credentials** — only the fields that provider needs. *Test* and *Live* credentials
   are stored separately. Secrets are write-only: after saving they show as "Saved" and can only be
   replaced or deleted. Keys of the wrong mode (a `rzp_live_` key in the Test slot, `sk_live_` for
   Test…) are rejected.
4. **Add the webhook** in the provider's dashboard using the URL shown for that mode. Test and
   Live have different URLs.
5. **Test connection**, then switch **Accept online payments** on. One gateway collects at a time.
6. Mode starts as **Test**. Going **Live** needs complete Live credentials, a passing credential
   check and typing `ENABLE LIVE PAYMENTS`.

## What Test mode means

A Test payment proves the wiring (link created, provider reached, webhook verified, status read
back). It moved **no real money**, so it does **not** mark the bill as paid. The UI says so.

## How a payment is confirmed

1. The cashier taps *Create payment link*. The **server** computes the balance from the bill
   (the client never sends an amount), converts it to integer minor units and creates the
   provider's hosted page. An open link for the same bill is reused, not duplicated.
2. The customer pays. The provider sends a webhook and redirects the customer to `/pay/return`.
3. **Neither is trusted for the outcome.** The webhook is verified (provider's documented
   signature scheme over the raw body, with a replay window where the provider supports one);
   it only names the payment. The server then asks the provider for the payment's real state with
   the merchant's secret key. Only if the provider says *paid*, in the *same currency*, for *exactly the amount
   requested*, is the bill settled.
4. Settlement is idempotent: an atomic claim plus the checkout `requestId` mean retries, duplicate
   webhooks and out-of-order events cannot double-pay. Duplicate event ids are recorded and ignored.
5. If money arrived but the bill cannot take it (edited, cancelled, already paid) or the provider
   reports a different amount, the payment is flagged **Needs review** in Settings → Payments;
   it is never silently dropped or applied.

## Refunds through the gateway

Orders → Refund. If the order was paid by an online payment, the dialog defaults to **Send it back to the
customer's original payment** (switch it off to refund by cash/UPI/store credit as before). The server:

1. checks the order and the payment can both still take that amount (cap = what the payment has not already
   refunded or reserved; cap = what the order still allows);
2. **reserves** the amount, then calls the provider **once** (Stripe with an idempotency key; Razorpay has none,
   so it is never retried automatically);
3. records the local refund (reports, stock return, VERI*FACTU) **only after the provider accepts it**.

Ambiguous outcomes are never guessed: a timeout, or the provider refunding but the local record failing, is
shown under **Settings → Payments → Refunds needing review** with what to check. Do not refund again until you
have looked in the provider dashboard. Needs the `refunds.process` permission.

## Secrets

* Stored in the database encrypted with AES-256-GCM, bound to restaurant + provider + mode.
* The key comes from **outside** the database: `INTEGRATION_SECRET_KEY`, or a mounted file named by
  `INTEGRATION_SECRET_KEY_FILE`. If neither is set it is derived from `JWT_SECRET` (set a dedicated
  key before storing live credentials, so rotating the JWT secret never strands them).
* Never returned by any API, never logged, never in audit rows, never sent to the browser or the
  Android app (the app is a thin client of your server; keys exist only on the server).
* `PUBLIC_BASE_URL` (or the first `CORS_ORIGIN`) is used for return and webhook URLs. A
  browser-supplied origin is honoured only if it is in `CORS_ORIGIN`.

### Docker
```yaml
# .env
INTEGRATION_SECRET_KEY=<long random string>      # or
INTEGRATION_SECRET_KEY_FILE=/run/secrets/integration_key
PUBLIC_BASE_URL=https://pos.example.com
```
Mount the secret file into the `backend` service (compose `secrets:` or a bind mount).

### Linux / Windows (.deb, MSIX, installer)
Set the same variables in the backend's environment file (Linux: the systemd `EnvironmentFile`;
Windows: machine environment variables or the service's environment) and restart the backend.
Webhooks need a URL reachable from the internet (Cloudflare Tunnel works).

### Android
The Android app uses your server's settings screens; there is nothing to configure in the app and
no payment secret is ever present on the device. Payment links open in the browser or are scanned
as a QR code.

## Maintaining the catalog

Built-in rows live in `apps/backend/src/payment-gateways/catalog-data.ts` (with the research date
and sources) and are refreshed into the `payment_gateway_catalog` table at start-up. A restaurant admin can add
its own entries (Custom provider). To add a gateway's *behaviour*, write an adapter implementing
`PaymentGatewayAdapter` (`adapters/adapter.ts`), register it in `adapters/registry.ts`, and name it in the
catalog. No other payment code changes.

### Research record (2026-11-05)
Selection criteria: hosted checkout/payment-link API usable without handling card data; established
acquirer or aggregator serving merchants in that country per its own docs or regulator; documented
developer API. The order is not a ranking. Vendor docs were read for Razorpay, Stripe and Cashfree;
the others were only checked for country availability. Stripe is not listed for India because its
availability there was limited/invite-only in the sources checked. PhonePe is in the catalog but off
by default (onboarding requirements not confirmed). Square, Adyen, Worldpay and Checkout.com country
availability was not re-verified. Sources are stored on each catalog row and shown in the API.

Update (2026-12-10): the hosted Stripe row was only seeded for US/GB/ES, so a German, Austrian or
Swiss restaurant saw no hosted Stripe at all while Stripe Terminal was listed. DE/AT/CH were added
after checking Stripe's own global availability list (https://stripe.com/global); the adapter code
is country-independent and was unchanged.

Update (2026-12-26): PAYONE was added for DE/AT/CH as a hosted-checkout gateway (adapter `payone`,
E-Payment API v2 at `payment.preprod.payone.com` / `payment.payone.com`). Checked while deciding
whether PAYONE could also cover *in-person card terminals*, which this repo supports only through
`stripe-terminal`:

* PAYONE's E-Payment API v2 has no terminal endpoints at all. All 44 documented paths are
  hosted checkouts, payment links, payments (`capture`, `cancel`, `refund`, `details`), tokens,
  mandates, payouts, products and `services/testconnection`. There is no reader, pairing or
  terminal call to integrate against.
* PAYONE's own "e-Terminal" product is **not** a terminal: it is a Merchant Portal form for
  card-not-present / MOTO entry and needs SAQ C-VT plus MOTO clearance from the acquirer.
* PAYONE is a Worldline joint venture (60% Worldline / 40% DSV, closing 2021-03-01), and its till
  interface is Worldline's **TIM** (Till Integration Module): a stateful TCP/IP session to the
  terminal on port 7784 (20007 in ZVT mode), SDKs for C/Java/.NET/Swift/JavaScript. The JavaScript
  SDK is not on npm; it is obtained through the Worldline partner portal. TIM is not REST and not
  cloud, so it does not fit the `PaymentGatewayAdapter` contract — it would need a local bridge
  process holding the terminal session.
* Worldline also ships **Terminal API Cloud**, which *would* fit (HTTPS REST, Bearer API key,
  Nexo Retailer v5.1, asynchronous webhooks, integration environment with a development terminal).
  It was **not** adopted because availability for PAYONE merchants could not be confirmed from
  public sources: API keys are requested by e-mail from Worldline integration support, the
  terminal must be a Worldline SmartPOS with the "Terminal API" app provisioned via UMID/UTID,
  and neither payone.com nor PAYONE's partner pages mention Terminal API — PAYONE documents TIM
  and "Tap on Mobile" (Android WPI) as its till interfaces. An independent market review of
  2026-08-01 likewise found PAYONE naming no cash-register interface on its public product pages.
  Whether a PAYONE-issued terminal can be enrolled in Terminal API Cloud is therefore an
  account-manager question, not something reading the docs answers.
* Consequence: in-person card payments stay on Stripe Terminal. PAYONE covers the online/hosted
  case only. This is a deliberate, documented limit, not an oversight.

## Trying it

Use each provider's sandbox: Razorpay/Stripe test keys; Cashfree sandbox keys; PAYONE preprod (test account at signup.preprod.payone.com, test host payment.preprod.payone.com, test cards per developer.payone.com/en/integration/how-to-integrate/test-cases). Create a bill at the
POS, press *Create payment link* in the checkout panel, pay with the provider's test instrument,
and watch Settings → Payments → Recent online payments show *Paid* with "Test (no real money)".
