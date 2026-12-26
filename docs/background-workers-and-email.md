# Background Workers and Email Outbox

The API and background workers are separate processes. Configure PostgreSQL, Redis, and the private `.env` before starting workers.

## Email worker

Configure SMTP settings and a verified sender before expecting delivery. The worker remains idle when SMTP is not configured.

Run one processing pass:

```powershell
npm run emails:process
```

Run the continuous worker:

```powershell
npm run emails:worker
```

## Order expiry worker

Run one processing pass:

```powershell
npm run orders:expire
```

Run the continuous worker:

```powershell
npm run orders:worker
```

Use a process supervisor or an appropriately configured scheduler in deployments. Monitor worker health, restarts, processing latency, and failed jobs.

Do not run multiple independent order-expiry schedulers unless you understand the database row-locking behavior and accept additional contention.

## Delivery semantics

The email outbox is at-least-once, not exactly-once. SMTP does not provide a universal idempotency key. If SMTP accepts a message and a worker crashes before recording SENT, the message may be delivered again after its claim lease expires.

Failures retry with exponential backoff, capped at one hour. After eight failed attempts the row becomes FAILED. Operators must inspect the failure and decide whether to requeue it. Do not blindly requeue verification or password-reset messages after their tokens expire.

## Encryption key rotation

New outbox payloads use AES-256-GCM. Keep old encryption keys available until all messages encrypted with them have been sent or deliberately removed under an approved retention policy.

The key map is secret material. Keep it in a deployment secret manager or private `.env`, never in source control, issue trackers, screenshots, or chat.

## Operational requirements before production

- Configure SPF, DKIM, and DMARC for the sender domain.
- Store SMTP credentials in a secret manager.
- Alert on old PENDING rows, FAILED rows, worker restarts, and delivery latency.
- Define retention and deletion for SENT and FAILED records.
- Test deliverability with controlled mailboxes.
