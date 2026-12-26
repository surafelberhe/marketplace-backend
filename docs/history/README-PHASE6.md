# Phase 6 integration notes

This archive is an additive patch for the current Phase 5 backend. It deliberately does not contain `.env`, `node_modules`, Docker volumes, or a backup copy.

## Merge

From the repository root, extract this archive and allow the listed files to merge into the existing project. Review the changed `src/app.js`, `src/routes/admin.routes.js`, `src/routes/seller.routes.js`, and `prisma/schema.prisma` rather than blindly replacing your local versions. No new npm dependencies are required.

## Apply and verify

1. Back up your current project and commit the Phase 5 baseline to Git.
2. Merge the patch.
3. Run `npx prisma format`.
4. Run `npx prisma validate`.
5. Run `npx prisma generate`.
6. Apply the additive migration using the API container:
   `docker compose exec api npx prisma migrate deploy`
7. Confirm:
   `docker compose exec api npx prisma migrate status`
8. Run:
   `npm test`
   `npm run test:coverage`

Do not run `prisma migrate reset`, `docker compose down -v`, or manually drop tables. Keep `.env` untouched.

## Important verification boundary

The patch was syntax-checked, but dependency-backed Jest tests and Prisma validation/generation were not executed in the build environment. Run the commands above in your project and share the complete output before treating Phase 6 as complete. The tests added here are unit tests with mocked Prisma calls; they are not a substitute for live PostgreSQL integration and authorization tests.

## External image hosting

Product image URLs must be HTTPS URLs already uploaded to a trusted image host. This patch does not upload, transform, or delete images in Cloudinary. Do not expose Cloudinary secrets in frontend code.
