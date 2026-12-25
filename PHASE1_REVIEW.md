# Phase 1 review guide

The Director can delegate daily operations by creating a separate Administrator account in Users. Each operator should have their own account so the Director can trace changes. Disable access when an assignment ends.

## Review in this order

| Work completed | Where to inspect | What to check |
| --- | --- | --- |
| Database and demo setup | [Schema](apps/api/prisma/schema.prisma), [migration](apps/api/prisma/migrations/202612180001_administration/migration.sql), [seed](apps/api/prisma/seed.ts) | ADMIN, departments, profile fields, current year constraint, session version, import batches and rows |
| Account permissions | [Account logic](apps/api/src/modules/admin/accounts.ts), [API routes](apps/api/src/modules/admin/admin.routes.ts), [registration](apps/api/src/app.ts) | Director controls privileged accounts. Administrators manage students, coaches, trainers and HODs. Deactivation preserves history. |
| Sign-in and reset | [Auth routes](apps/api/src/modules/auth/auth.routes.ts), [middleware](apps/api/src/middleware/auth.ts), [login](apps/web/src/pages/Login.tsx), [auth state](apps/web/src/auth/AuthContext.tsx) | Temporary password expires after 72 hours. Users choose a password before receiving access. Reset and deactivation invalidate sessions. |
| Directory and setup | [Directory](apps/web/src/pages/Directory.tsx), [Administration](apps/web/src/pages/Administration.tsx) | Search, filter, edit, export, assign sports, change status, maintain departments and academic years, inspect OD status and audit events |
| Excel workflow | [Parser and validation](apps/api/src/modules/admin/imports.ts), [import screen](apps/web/src/pages/ImportUsers.tsx), [API dependencies](apps/api/package.json) | Separate student and staff templates, workbook size checks, row validation, duplicate detection, explicit confirmation, history and error reports |
| Navigation and dashboards | [Routes](apps/web/src/App.tsx), [sidebar](apps/web/src/components/Layout.tsx), [dashboard](apps/web/src/pages/Dashboard.tsx), [styles](apps/web/src/pages/administration.css) | Administrator home and Director supervision in both themes |
| Existing operations | [Shared access](apps/api/src/modules/common/access.ts), [API modules](apps/api/src/modules), [web pages](apps/web/src/pages) | Review sports, competition, session, report and reference permissions. ADMIN can monitor OD status. Approval decisions, medical details, final medal verification and full audit access remain restricted. |
| Regression coverage | [Integration tests](apps/api/test/administration.test.cjs), [QR test](apps/api/test/approval.test.cjs) | Six-role administration access, onboarding, session invalidation, workbook workflow and printed QR destination |

## Manual review

1. Open the local app as Director. Check Administration & supervision, Users and Audit log. Create a dedicated Administrator for a new operator.
2. Sign in as Administrator. Verify privileged account controls and the full audit log are unavailable. Check departments, the current academic year and sport names before importing.
3. Download a template under Bulk import. Try one new row, a duplicate and an unknown department. Preview before confirming. Only valid rows should be applied. Use up to 500 data rows and 2 MB per workbook.
4. Enable updates only for matching identities. Imports add or reactivate listed sports. Manual staff edits replace assignments, so review every selected sport before saving.
5. Treat the temporary password CSV as sensitive. Deliver each password privately, then remove the file. If a password is lost, issue a reset. Never commit credentials or real workbooks.
6. Check import history as the operator and review the activity as Director. Test first sign-in and deactivation with a disposable account.

## Reproduce checks

Use a local development PostgreSQL database. The integration suite creates a disposable schema. For existing installations, back up the database, install dependencies, generate the Prisma client and deploy migrations before running the updated app. Keep demo seed accounts out of production.

```powershell
npm.cmd run build -w apps/web
npm.cmd run build -w apps/api
Set-Location apps/api
node --test test/administration.test.cjs test/approval.test.cjs
```

The automated QR check verifies the encoded destination. Public availability still depends on deployment. Browser checks covered the Modern Administrator directory and import page and the Director audit page in both themes. A full production load test and a live institutional import remain outside these checks.
