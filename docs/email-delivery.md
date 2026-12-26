# Email delivery operations

The API writes verification and password-reset messages to `email_outbox` in the same database transaction as their token records. The outbox encrypts message payloads (including bearer links) with AES-256-GCM using a key derived from `APP_SECRET`; changing `APP_SECRET` makes pending messages undecryptable, so keep it stable and back it up securely. Delivery is performed by a separate worker command; API requests do not depend on SMTP availability.

Configure `FRONTEND_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` in `.env`. Do not commit credentials. Use a provider-issued SMTP credential, not a personal mailbox password.

Apply the migration, then run `npm install` in the repository root, `npx prisma generate`, and `npx prisma migrate deploy`. Schedule `npm run emails:process` every minute (Windows Task Scheduler or cron). Multiple worker instances are safe to run concurrently due to conditional row claims. A worker retries with exponential backoff and marks messages FAILED after eight attempts. Monitor pending/failed outbox rows; FAILED messages require operator intervention.

SMTP must use TLS in production. Set `SMTP_SECURE=true` for implicit TLS providers (typically port 465); use `false` with STARTTLS providers (typically port 587). Verify sender domain and SPF/DKIM/DMARC with the mail provider.
