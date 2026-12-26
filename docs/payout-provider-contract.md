# Payout provider execution contract

## Current behavior

Seller payout requests reserve the requested amount in the append-only seller ledger. An administrator can approve or reject a request. Approval does **not** mean a transfer has occurred.

The payout worker processes approved requests only when a concrete adapter is registered. This repository intentionally ships with no live payout adapter. Therefore, with the default registry, approved requests remain approved and reserved; no bank transfer is attempted.

## Adapter contract

Register adapters in `src/payouts/register-providers.js` using `registerPayoutProvider(adapter, { default: true })`.

An adapter must expose:

- `code`: stable lowercase identifier.
- `createTransfer({ idempotencyKey, amount, currencyCode, destinationRef, metadata })`: create or return the same transfer for repeated calls with the same idempotency key.
- `getTransferStatus({ reference, idempotencyKey })`: retrieve the authoritative transfer state.

Both methods must resolve to `{ status, reference, message? }`, where status is exactly `PENDING`, `SUCCEEDED`, or `FAILED`. `FAILED` must mean a definitive terminal failure, not a timeout, transport error, temporary provider outage, or unknown result. Non-failed results must include a stable provider reference.

## Safety behavior

- The worker uses `marketplace-payout-<payout UUID>` as the provider idempotency key.
- Provider calls happen outside database transactions.
- A database lock token prevents an expired worker from finalizing a payout after another worker has reclaimed it.
- `PENDING` results remain in `PROCESSING` and are polled later.
- Network errors and ambiguous outcomes remain `PROCESSING`; funds remain reserved and the same idempotency key is retried.
- Only an authoritative terminal `FAILED` response releases the reservation.
- `SUCCEEDED` records an append-only `PAYOUT_PAID` ledger marker. The original `PAYOUT_HOLD` remains the balance deduction.
- The provider must support durable idempotency and status lookup. An adapter that cannot guarantee these properties must not be registered.

## Operating the worker

Run one-shot processing with `npm run payouts:process`, or run the polling worker with `npm run payouts:worker`. Deploy the worker as a separate process from the API. Do not run it until a real provider adapter has been implemented, reviewed, and tested in that provider's sandbox.

This is a provider-neutral execution framework, not a live payment or bank-transfer integration. Before enabling real transfers, verify provider eligibility, settlement rules, beneficiary verification, limits, reconciliation, and legal/regulatory suitability for the operating country.
