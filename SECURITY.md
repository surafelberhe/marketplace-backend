# Security Policy

## Supported project status

This repository is under active development. Security fixes and dependency updates are reviewed as the project evolves. Do not assume that every release is suitable for production use.

## Reporting a vulnerability

Do not publish credentials, exploit details, or unpatched vulnerability information in a public issue.

Use GitHub's private vulnerability reporting or security advisory feature if it is enabled for this repository.

Include:

- A clear description of the affected component.
- Steps to reproduce the issue safely.
- The potential impact.
- Any suggested mitigation.

Do not include real customer data, access tokens, passwords, or production secrets in a report.

## Secret handling

Never commit `.env` files, private keys, signing secrets, database passwords, SMTP credentials, or provider webhook secrets.

If a credential is exposed, revoke or rotate it. Removing it from a later commit does not make the exposed credential safe.
