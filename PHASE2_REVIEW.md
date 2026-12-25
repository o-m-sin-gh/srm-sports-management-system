# Phase 2 review — email and password recovery

## Changes by feature

1. [Migration](apps/api/prisma/migrations/202612180002_email/migration.sql) and [schema](apps/api/prisma/schema.prisma) add EmailJob. Each row tracks the recipient ID, session version, event category, attempts, next delivery and send time. No raw reset link is stored in PostgreSQL.
2. [Notification hook](apps/api/src/lib/notify.ts), [worker](apps/api/src/lib/mail.ts) and [startup](apps/api/src/server.ts) queue messages alongside existing alerts. The worker checks every three seconds and retries delivery failures up to four times. Mail includes the category and a portal link. Application details, medical information and results stay inside the app.
3. [Recovery endpoints](apps/api/src/modules/auth/recovery.ts) use a generic response, IP throttling and a two-minute per-account cooldown. Signed links expire after 30 minutes. Changing the password invalidates all outstanding links for that session version, revokes sessions and queues a confirmation. [Session issuance](apps/api/src/modules/auth/auth.routes.ts) checks for concurrent resets.
4. [Login](apps/web/src/pages/Login.tsx), [routes](apps/web/src/App.tsx) and [recovery page](apps/web/src/pages/Recovery.tsx) provide the request and confirmation forms. The token travels in a URL fragment and the reset POST body. Never share the link or log request bodies.
5. [Integration tests](apps/api/test/administration.test.cjs) exercise the API in a disposable database schema with captured emails. Run the build and test commands in [Phase 1](PHASE1_REVIEW.md).

## Local review

Open /login and choose Forgot password. Use a disposable account. Under development defaults, open the latest JSON file in %USERPROFILE%\.srm-sports\mail and copy the reset URL from the text field into a browser. Preview files contain usable credentials until expiry. Delete them after testing. Completing the form changes the account password. Check the confirmation email and try the link again.

## Deployment

Apply the migration and regenerate Prisma before starting the updated API. See [environment settings](apps/api/.env.example) and [validation](apps/api/src/config/env.ts). Production email defaults to off. For live delivery set MAIL_MODE=resend, MAIL_FROM to a verified sender, RESEND_API_KEY through secret management and PUBLIC_WEB_URL to the HTTPS portal origin. Configure the web server to serve the app on /reset-password. Keep local and production databases separate.

Before rollout, verify delivery to a controlled mailbox and check retry handling. Monitor jobs with no due date and no sent time for skipped or failed messages. Set a retention schedule for job history. No live provider delivery, bounce tracking or automatic history cleanup was tested here.
