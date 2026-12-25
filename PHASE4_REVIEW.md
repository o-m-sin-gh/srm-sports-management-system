# Phase 4 review — essential security

The changes are limited to the API, its tests, dependencies, configuration examples and a manual local backup command. No database migration, new sidebar item or mandatory second factor was introduced.

## Review by task

| Change | Files and behavior |
| --- | --- |
| Authentication | [Auth routes](apps/api/src/modules/auth/auth.routes.ts), [middleware](apps/api/src/middleware/auth.ts). Pin access tokens to HS256 and require version and expiry. Consume the previous refresh token inside the transaction that creates its replacement. Replaying an already revoked, unexpired token invalidates the account's sessions. A valid temporary-password challenge no longer counts as a failed login. |
| New passwords | [Password checks](apps/api/src/modules/auth/password.ts), [recovery](apps/api/src/modules/auth/recovery.ts). Both first login and recovery require 12–128 characters and reject single-character repetition and a short list of predictable passwords. Existing demo passwords remain usable. |
| Permissions | [Application scope](apps/api/src/modules/applications/applications.scope.ts). HODs and coaches need a current-year active enrollment in an assigned sport to see a student's non-medical applications. Previous-year enrollment alone no longer grants access. Existing student, Director and administration rules remain in place. |
| API and inputs | [App](apps/api/src/app.ts), [errors](apps/api/src/middleware/error.ts), [environment](apps/api/src/config/env.ts), [example](apps/api/.env.example). Unlisted browser origins are rejected for writes. API responses default to private, no-store. Malformed and oversized JSON return 400 and 413. Generic errors no longer log raw error objects. |
| Uploads | [Validation](apps/api/src/lib/uploads.ts), [applications](apps/api/src/modules/applications/applications.routes.ts), [gallery](apps/api/src/modules/competitions/competitions.routes.ts), [Excel](apps/api/src/modules/admin/imports.ts). JPEG and PNG files are decoded with Sharp at a maximum of 50 million input pixels. Check extensions and declared types. Supporting PDFs receive basic header, cross-reference and end-marker checks. The original bytes are preserved. Existing Excel size and workbook checks still apply. |
| Audit | Director → Settings → Audit log. Look for auth.logout, auth.refresh_reuse_detected, application.approval_link, competition.photos_added and competition.photo_removed. Link issuance does not prove a download completed. |
| Backup | [Script](scripts/backup.cjs), [command](package.json), [.gitignore](.gitignore). Creates a timestamped custom-format PostgreSQL dump, decodes it with pg_restore and renames it only after success. |

## Run and review

From the project root, with Docker Desktop running and development settings configured, use PowerShell.

```powershell
npm.cmd install
docker compose up -d postgres
npm.cmd run db:backup
npm.cmd run build -w apps/api
Set-Location apps/api
node --test test/*.test.cjs
```

- [Integration tests](apps/api/test/administration.test.cjs) use a disposable local schema. [Security tests](apps/api/test/security.test.cjs) exercise file handling, password checks and per-account limits.
- For local use, open http://localhost:5173. Add any alternate frontend origins to CORS_ORIGIN. Leave TRUSTED_PROXY unset for direct access. If deploying behind a reverse proxy, configure its exact IP and ensure it overwrites forwarded client addresses.
- API traffic is limited to 600 requests per minute per IP. Authenticated multipart routes share 30 requests per minute per account, including Excel preview and confirm. Counters are local to each API process. Review these limits before a large campus trial using a shared IP.
- The backup targets the repository's Docker Compose postgres service and srm_sports database, independent of DATABASE_URL. Files live in %USERPROFILE%\.srm-sports\backups. The archive is unencrypted and includes sensitive database records. Keep it private. Uploaded files, keys and configuration are separate. Archive decoding is not a live restore test.
- PDF checks are structural only. Malware scanning and document sanitization have not been implemented. File handling follows the layered approach in the [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html). See [PostgreSQL pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) for archive format details.

## Deferred

Review 2FA, distributed rate limits, encrypted off-site backups, restoration drills, monitoring, emergency controls and live deployment settings before handling real college data.
