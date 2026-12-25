# SRM SPORTS

**Sports Administration, Athlete Performance & Competition Intelligence System**
for the Department of Sports, SRM Institute of Science and Technology, Kattankulathur (SRM-KTR).

A role-based web application that digitises the department's day-to-day work: student applications and approvals,
sports enrollment, training sessions and attendance, competitions and results, gym programmes, reports and dashboards.
It is database-driven, with a real backend, persistent data and per-role permissions on every request.

---

## Contents

1. [Project status](#1-project-status)
2. [Features by role](#2-features-by-role)
3. [Tech stack](#3-tech-stack)
4. [Architecture and repository layout](#4-architecture-and-repository-layout)
5. [Getting started](#5-getting-started)
6. [Configuration](#6-configuration)
7. [How the system works](#7-how-the-system-works)
8. [API reference](#8-api-reference)
9. [Data model](#9-data-model)
10. [Security](#10-security)
11. [Frontend](#11-frontend)
12. [Development guide](#12-development-guide)
13. [Deployment checklist](#13-deployment-checklist)
14. [Troubleshooting](#14-troubleshooting)
15. [Roadmap](#15-roadmap)

---

## 1. Project status

All six roles (Student, Coach, Gym Trainer, HOD, Administrator, Director of Sports) have API and web access. See the [Phase 1 review guide](PHASE1_REVIEW.md) for delegated administration and Excel imports.

**Verified so far**
- The API and the web app type-check with no errors, and the web app builds, including from a clean copy of the zip.
- Logic that would fail silently was tested in isolation: attendance percentages, team-medal counting, IST date handling,
  CSV formula protection, gym progress calculations, and PDF/Excel/CSV output (including a multi-page PDF inspected visually).

**Not yet verified**
- Nothing has been run against a live PostgreSQL database or MinIO/S3. The first `migrate` + `seed` run is the real test, so expect
  a few small fixes. Please report errors verbatim.
- Screens have not been checked in a real browser or on a phone.
- There is no automated test suite in the repository yet.

See [Roadmap](#15-roadmap) for what is not built.

---

## 2. Features by role

| Role | What they can do |
|---|---|
| **Student** | See their sports profile (enrollments, attendance %, upcoming sessions, recent attendance); submit medical leave, On-Duty, holiday and other applications with attachments and track their status; download approved application PDFs; see competition entries, verified results and achievements; view their gym plan, sessions and progress charts; receive notifications. |
| **Coach** | See assigned sports and rosters with attendance %; enroll athletes by register number; schedule training sessions (single or weekly series); take attendance; create competitions, enter athletes and fixtures, submit results for verification; export attendance and training reports for their sports. |
| **Gym Trainer** | Maintain the shared exercise library; build workout plans; schedule gym sessions; log sets, reps, weight, time and distance; follow each athlete's progress; export the gym activity report. |
| **HOD** | Read-only oversight of the sports in their scope: overview dashboard, rosters, attendance, sessions, competitions, Competition Intelligence, gym data and reports. |
| **Director of Sports** | Everything, institution-wide: decide on applications (Approve, Decline, Call for an in-person meeting, Custom response); verify competition results; manage sports and coach assignments; overview dashboard with staff monitoring; Competition Intelligence with filters, medal tallies and exports; all reports. |

Cross-cutting: secure authentication, role-based access control, audit logging, in-app notifications, search and filters on
lists, interactive dashboards, and PDF / Excel / CSV reports.

---

## 3. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, lucide-react |
| Backend | Node.js, Express 4, TypeScript, Zod (validation) |
| Database | PostgreSQL 16 with Prisma ORM (26 models) |
| Files | Local disk in development, any S3-compatible storage in production; pdfkit (PDFs), ExcelJS (Excel) |
| Auth | argon2 password hashing, JWT access tokens, rotating refresh tokens |
| Machine learning | Python, FastAPI, Pandas, Scikit-learn (**planned, not built**) |
| Local infrastructure | Docker Compose (PostgreSQL; optional MinIO) |

---

## 4. Architecture and repository layout

```
 Browser (React SPA, :5173)
     |  /api/*  (Vite dev proxy; same origin so the refresh cookie works)
     v
 Express API (:4000)  ----->  PostgreSQL (Prisma)
     |
     +----------------------> File storage: local disk (dev) or S3 / MinIO (application documents, approval PDFs)
     |
     +- (planned) -----------> FastAPI ML service (called by the API only, never by the browser)
```

```
srm-sports/
├─ docker-compose.yml          PostgreSQL (+ optional MinIO under the `s3` profile)
├─ package.json                npm workspaces: apps/*
└─ apps/
   ├─ api/
   │  ├─ prisma/
   │  │  ├─ schema.prisma      the data model
   │  │  └─ seed.ts            demo data (refuses to run in production)
   │  └─ src/
   │     ├─ app.ts, server.ts  Express setup, route mounting
   │     ├─ config/env.ts      validated environment variables
   │     ├─ lib/               prisma, audit, notify, storage (local or S3), pdf, csv, time (IST), errors
   │     ├─ middleware/        authenticate, requireRole, asyncHandler, error handler
   │     └─ modules/
   │        ├─ auth/           login, refresh, logout, me
   │        ├─ applications/   submit, list, decide, withdraw, documents, approval PDF
   │        ├─ sports/         sports, coach assignment, enrollments
   │        ├─ sessions/       training sessions and attendance
   │        ├─ competitions/   competitions, entries, fixtures, results, verification
   │        ├─ intelligence/   Competition Intelligence queries, medal tally
   │        ├─ gym/            exercises, plans, sessions, set logging, progress
   │        ├─ reports/        PDF / Excel / CSV renderer and report endpoints
   │        ├─ dashboard/      Director / HOD overview
   │        ├─ notifications/  in-app notifications
   │        ├─ files/          serves signed download links when storage is local
   │        ├─ me/             the student's own profile views
   │        ├─ reference/      academic years, staff directory
   │        └─ common/         shared access rules, academic-year helpers, attendance stats
   └─ web/
      └─ src/
         ├─ main.tsx, App.tsx  providers and routes
         ├─ auth/              AuthContext (in-memory access token, silent refresh)
         ├─ lib/               api client, types, formatters
         ├─ components/        Layout, UI primitives, AttendanceSheet, charts, medal widgets
         └─ pages/             one file per screen
```

---

## 5. Getting started

### Prerequisites
- **Node.js 20 or newer** (tested with 22)
- **Docker Desktop** (runs PostgreSQL)
- Two terminal windows

### Steps

**1. Install dependencies** (one install at the repo root covers both apps)
```bash
cd srm-sports
npm install
```

**2. Start PostgreSQL**
```bash
docker compose up -d
docker compose ps          # the postgres service should be running
```
Uploaded files and approval PDFs are stored on local disk by default (`apps/api/storage/`), so no other service is needed for
development. To try S3-compatible storage locally instead, see [File storage](#file-storage).

**3. Configure the API**
```bash
cd apps/api
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```
Edit `.env` and replace `JWT_ACCESS_SECRET` with a long random value:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**4. Create the tables and load demo data** (from `apps/api`)
```bash
npx prisma migrate dev --name init
npm run db:seed
```
After this works, commit `apps/api/prisma/migrations/`. It is your database history.

**5. Start the API** (from `apps/api`)
```bash
npm run dev
```
Check `http://localhost:4000/health`, which should return `{"status":"ok"}`. Uploaded files appear under `apps/api/storage/`.

**6. Start the web app** (second terminal, from the repo root)
```bash
npm run dev:web
```
Open **http://localhost:5173**. Always use this address, not the API's, so the login cookie works.

### Demo accounts

Password for all: `ChangeMe@123` (set by `SEED_PASSWORD`).

| Email | Role | Notes |
|---|---|---|
| `director@srmsports.test` | Director of Sports | sees everything |
| `admin@srmsports.test` | Administrator | manages everyday operations and imports |
| `hod@srmsports.test` | HOD | scope: Cricket and Football |
| `coach@srmsports.test` | Coach | assigned to Cricket |
| `trainer@srmsports.test` | Gym Trainer | owns the sample exercises and plan |
| `student1@srmsports.test` | Student (Arun Kumar, `RA2611001010001`) | Cricket; has gym history and a cricket medal |
| `student2@srmsports.test` | Student (Meera Nair, `RA2611001010002`) | Football; has a football silver |

Seed data: academic year 2026-27 (current), three sports (Cricket, Football, Athletics), one Cricket session that is open for
attendance right now plus one next week, two completed and verified competitions, four gym exercises, a strength plan and four logged
gym sessions.

### A good first walkthrough
1. As `student1`: submit a **medical leave** application with a PDF attached.
2. As `director`: open it, **Approve** it. Back as `student1`, see the notification and download the approval PDF.
3. As `coach`: open Sports > Cricket > Sessions, open the current session and take attendance. Save.
4. As `director`: check the home overview, **Competition intelligence**, and download a report (Excel or PDF).
5. As `trainer`: open Athletes > Arun Kumar > Progress.
6. As `student1`: check **My sports** and **My gym**.

---

## 6. Configuration

All settings live in `apps/api/.env` (template: `.env.example`) and are validated at startup (`src/config/env.ts`); the API refuses to
start with missing or invalid values.

| Variable | Default (dev) | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | `production` turns on secure cookies and blocks seeding |
| `PORT` | `4000` | API port |
| `DATABASE_URL` | `postgresql://srm:srm_dev_password@localhost:5432/srm_sports` | PostgreSQL connection |
| `JWT_ACCESS_SECRET` | placeholder | Signs access tokens. **Must be 32+ random characters; replace it.** |
| `ACCESS_TOKEN_TTL` | `15m` | Access token lifetime |
| `REFRESH_TOKEN_DAYS` | `14` | Refresh token lifetime |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed browser origin(s), comma-separated |
| `STORAGE_DRIVER` | `local` | `local` (files on disk) or `s3` (S3-compatible service) |
| `STORAGE_DIR` | `./storage` | Where files go when the driver is `local` (relative to `apps/api`) |
| `S3_ENDPOINT` | unset | Only for `s3`: MinIO URL, or leave empty for AWS S3 |
| `S3_REGION` | `us-east-1` | Only for `s3` |
| `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | unset | Required when `STORAGE_DRIVER=s3`; the API refuses to start without them |
| `SEED_PASSWORD` | `ChangeMe@123` | Password for seeded demo users (dev only) |

Docker Compose defaults (`docker-compose.yml`): PostgreSQL user `srm`, password `srm_dev_password`, database `srm_sports`.
If you change a credential, change it in both places.

### File storage

| Driver | Use for | How it works |
|---|---|---|
| `local` (default) | development, or a single server you back up yourself | Files are written under `STORAGE_DIR`. Download links are short-lived signed tokens served by the API at `/api/v1/files/:token`. |
| `s3` | production | Any S3-compatible service (AWS S3, MinIO, ...). Download links are 5-minute signed bucket URLs; the bucket stays private. |

Both drivers sit behind one interface (`src/lib/storage.ts`), so the rest of the app is identical. Local storage rules: keys cannot escape
the storage directory, tokens expire after 5 minutes, and an access token cannot be used as a file link or the other way round.
Back up `STORAGE_DIR` if you rely on it.

To try MinIO locally: `docker compose --profile s3 up -d`, create the bucket named in `S3_BUCKET`, and set `STORAGE_DRIVER=s3` with the
`S3_*` values in `.env`. MinIO's image locations change from time to time; if the pull fails, point `image:` in `docker-compose.yml` at one you can reach.

---

## 7. How the system works

### 7.1 Access model

Permissions are enforced on the server for every request, in two layers:

1. **Role gate**: `requireRole(...)` on routes that belong to specific roles.
2. **Data scope**: one shared helper per area decides *which rows* a user may see. Out-of-scope IDs return **404**, not 403, so
   the existence of a record is not revealed.

| Area | Director | HOD | Coach | Gym Trainer | Student |
|---|---|---|---|---|---|
| Sports, rosters, sessions | all (read/write) | scoped sports (read) | assigned sports (read/write) | none | own enrolled sports (read) |
| Applications | all | their sports' students, **not medical leave** (read) | same as HOD | none | own |
| Competitions | all | scoped (read) | assigned sports (read/write) | none | own entries and verified results |
| Competition Intelligence, Overview | all | scoped | none | none | none |
| Gym | all (read/write) | scoped athletes (read) | scoped athletes (read) | all current athletes (read/write) | own |
| Reports | all | scoped | attendance, training, gym (scoped) | gym | none |

Shared rules live in `modules/common/access.ts`, `modules/applications/applications.scope.ts` and `modules/gym/access.ts`.
A student counts as enrolled only while **ACTIVE in the current academic year**.

### 7.2 Applications and approvals

```
SUBMITTED -> UNDER_REVIEW (Director opens it)
          -> APPROVED | DECLINED               final
          -> MEETING_REQUESTED | CUSTOM_RESPONSE   stay open for a follow-up decision
          -> WITHDRAWN (by the student, while open)
```
- Types: Medical leave, On-Duty, Holiday, Other. Medical leave requires at least one attachment.
- Uploads: up to 5 files, 5 MB each, PDF/JPG/PNG, **verified by file signature** (not the browser-supplied type), stored privately.
- A Director decision runs in **one transaction**: compare-and-set on status (two simultaneous decisions cannot both win), the
  decision record, the student notification and the audit entry. *Approve* also generates and stores the approval PDF.
- *Call for a meeting* requires a future date and time; *Custom response* requires a message.
- Students download documents and approval PDFs through **5-minute signed links** (S3 URLs, or API-served tokens for local storage).

### 7.3 Sports, sessions and attendance

- Coaches enroll athletes by register number for an academic year; enrollments can be paused, withdrawn or reactivated.
- Sessions can repeat weekly (up to 26 weeks). Enrolled athletes get one notification per scheduling request.
- A session's **roster** is the sport's ACTIVE enrollments in the academic year containing the session date.
- Attendance opens **30 minutes before** a session starts and can be corrected afterwards (every save is audit-logged).
  Athletes newly marked absent are notified.
- **Attendance %** = (present + late) / (present + late + absent). Excused sessions are excluded from both sides.
- The attendance sheet shows "approved on-duty" or "approved leave" for athletes with an approved application that day, with a button
  to excuse them. Coaches never learn that a leave was medical.

### 7.4 Competitions and Competition Intelligence

- Lifecycle: Planned > Registration open > Ongoing > Completed (or Cancelled), with fixed allowed transitions.
- Entries require the athlete to be ACTIVE in that sport for the competition's academic year.
- **Results are verified.** A coach's results are saved as *unverified* and the Director is notified. Only verified results count in
  official figures, appear to students and create **Achievements**. A Director's own entries are verified immediately. Any
  non-Director edit of a verified result sends it back for verification.
- **Team medals count once.** Entries sharing a team name within one competition and event are one team: the institution's tally counts
  the medal once, while each member keeps personal credit and an Achievement.
- Medal and rank must agree (gold = 1, silver = 2, bronze = 3).
- Intelligence filters: academic year, sport, level, date range, athlete, medal, and an "include unverified" switch. Athlete
  leaderboard points: gold 3, silver 2, bronze 1.
- Aggregation is in memory and refuses queries over **20,000 entries**. Move to SQL aggregation if the data outgrows that.

### 7.5 Gym

- One **exercise library** shared by all trainers. Each exercise declares what is recorded (weight, reps, duration, distance); logging a
  value the exercise does not track is rejected. After sets exist, an exercise's measurements are locked; archive it and add a new one.
- **Plans** hold ordered items with targets (sets, reps, weight, rest, optional day: 0 = Monday ... 6 = Sunday). Trainers edit their own plans;
  the Director can edit any.
- **Sessions** are scheduled by trainers and logged set by set. Logging replaces a session's sets in one transaction; sessions more than
  12 hours ahead cannot be logged.
- **Progress** per exercise and session: top set (heaviest weight, more reps breaks ties), estimated 1-rep max (Epley, sets of 1 to 12
  reps only), total volume, best duration and distance, plus personal bests.

### 7.6 Reports and dashboards

- Reports: **attendance, training sessions, competition results, applications (Director only), gym activity**, each as Excel, PDF or CSV
  from one renderer, so numbers and columns are identical across formats. Capped at 20,000 rows. Every export is **audit-logged**.
- CSV neutralises spreadsheet formulas (`=`, `+`, `-`, `@`); PDFs truncate long text to fit columns and repeat the header on every page.
  PDFs use a standard font, so **non-Latin names may not display in PDF** (Excel and CSV keep every character).
- The **Overview** (Director, HODs): needs-attention list, KPIs, an 8-week attendance chart, a sport-by-sport table, lowest attendance
  (athletes below 75% with at least 3 counted sessions), upcoming competitions, and coach activity including sessions with missing attendance.

### 7.7 Time zones

The department operates in India Standard Time. Times shown in notifications and reports are formatted in IST regardless of the
server's clock. Date-only fields (such as application dates) are matched to sessions by IST calendar day.

---

## 8. API reference

Base path: `/api/v1`. All routes except `auth/login`, `auth/refresh`, `auth/logout` and `/health` need
`Authorization: Bearer <access token>`. Errors have the shape `{ "error": { "code", "message", "issues?" } }`.

### Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{email, password}`. Rate-limited (20 per 15 min). Sets the refresh cookie |
| POST | `/auth/refresh` | Rotates the refresh token, returns a new access token |
| POST | `/auth/logout` | Revokes the refresh token |
| GET | `/auth/me` | Current user and profile |

### Applications
| Method | Path | Who |
|---|---|---|
| POST | `/applications` (multipart: `type, subject, reason, fromDate, toDate, documents[]`) | Student |
| GET | `/applications?status&type&q&from&to&page` | scoped by role |
| GET | `/applications/:id` | scoped |
| GET | `/applications/:id/documents/:docId/url` | scoped; signed URL |
| GET | `/applications/:id/approval-pdf` | scoped; signed URL |
| POST | `/applications/:id/withdraw` | Student (owner) |
| POST | `/applications/:id/decision` `{action, message?, meetingAt?}` | Director |

`action`: `APPROVE`, `DECLINE`, `CALL_FOR_MEETING` (needs `meetingAt`), `CUSTOM_RESPONSE` (needs `message`).

### Sports, enrollment, sessions, attendance
| Method | Path | Who |
|---|---|---|
| GET | `/sports`, `/sports/:id` | Director, HOD, Coach (scoped) |
| POST, PATCH | `/sports`, `/sports/:id` | Director |
| POST, DELETE | `/sports/:id/coaches[/:staffId]` | Director |
| GET | `/sports/:id/enrollments` (roster with attendance %) | staff with read access |
| POST | `/sports/:id/enrollments` `{registerNo, position?}` | Director, assigned coach |
| PATCH | `/enrollments/:id` `{status?, position?}` | Director, assigned coach |
| GET | `/sessions?sportId&from&to&order` | scoped |
| POST | `/sessions` (`repeatWeeks` 1 to 26) | Director, assigned coach |
| GET, PATCH, DELETE | `/sessions/:id` (delete only before attendance) | read: scoped; write: Director, assigned coach |
| GET, PUT | `/sessions/:id/attendance` | read: staff; write: Director, assigned coach |
| GET | `/academic-years` | any signed-in user |
| GET | `/staff?role=COACH` | Director |

### Competitions and Competition Intelligence
| Method | Path | Who |
|---|---|---|
| GET, POST | `/competitions` | Director, HOD (read), Coach (assigned sports) |
| GET, PATCH, DELETE | `/competitions/:id` | read: scoped; write: Director, assigned coach |
| POST, DELETE | `/competitions/:id/entries[/:entryId]` | Director, assigned coach |
| PUT | `/competitions/:id/results` (bulk; send only changed rows) | Director, assigned coach |
| POST | `/competitions/:id/results/verify` | Director |
| POST, PATCH, DELETE | `/competitions/:id/fixtures[/:fixtureId]` | Director, assigned coach |
| GET | `/intelligence/summary`, `/results`, `/results.csv`, `/athletes/:id` | Director, HOD (scoped) |

Intelligence filters: `academicYearId, sportId, level, from, to, q, verifiedOnly` (plus `medal` for results and export).

### Gym
| Method | Path | Who |
|---|---|---|
| GET, POST, PATCH | `/gym/exercises[/:id]` | Gym Trainer, Director |
| GET | `/gym/athletes?q&mine&page`, `/gym/athletes/:id` | Trainer, Director; HOD, Coach (scoped, read-only) |
| POST, GET, PUT, DELETE | `/gym/plans`, `/gym/plans/:id` | Trainer, Director (edit own plans) |
| GET, POST, PATCH, DELETE | `/gym/sessions[/:id]` | schedule: Trainer, Director; read: scoped, and the athlete's own |
| PUT | `/gym/sessions/:id/log` `{sets[], complete?, durationMin?, notes?}` | Trainer, Director |

### Student views, notifications, reports, dashboard
| Method | Path | Who |
|---|---|---|
| GET | `/me/sports`, `/me/competitions`, `/me/gym` | Student |
| GET | `/notifications?unreadOnly&page`, POST `/notifications/read-all`, POST `/notifications/:id/read` | any |
| GET | `/reports/attendance`, `/reports/training` (`?format=xlsx\|pdf\|csv`) | Director, HOD, Coach (scoped) |
| GET | `/reports/gym` | Director, HOD, Coach, Gym Trainer (scoped) |
| GET | `/reports/competitions` | Director, HOD |
| GET | `/reports/applications` | Director |
| GET | `/dashboard/overview` | Director, HOD |

---

## 9. Data model

26 models (`apps/api/prisma/schema.prisma`).

| Area | Models |
|---|---|
| Identity | `User`, `RefreshToken`, `StudentProfile`, `StaffProfile` |
| Organisation | `AcademicYear`, `Sport`, `HodScope`, `CoachAssignment`, `SportEnrollment` |
| Training | `TrainingSession`, `AttendanceRecord` |
| Gym | `Exercise`, `WorkoutPlan`, `WorkoutPlanItem`, `GymSession`, `GymSetLog` |
| Competitions | `Competition`, `CompetitionEntry`, `Fixture`, `Result`, `Achievement` |
| Applications | `Application`, `ApplicationDocument`, `ApplicationAction` (immutable decision history) |
| Platform | `Notification`, `AuditLog` |

Design notes:
- Enrollment is per academic year (`SportEnrollment` is unique on student + sport + year).
- `CompetitionEntry.eventName` and `teamName` are non-null with `""` meaning "none", so the unique constraint actually prevents duplicate entries.
- Exercises are archived, not deleted, because logged sets reference them.
- `Result.verifiedAt` separates official from unofficial results.
- Audit actions include `auth.login`, `auth.login_failed`, `auth.refresh_reuse_detected`, `application.submit|approve|decline|...|document_access`,
  `sport.*`, `enrollment.*`, `session.*`, `attendance.save`, `competition.*`, `fixture.*`, `gym.*` and `report.export`.

---

## 10. Security

- **Passwords**: argon2. **Login** is rate-limited and failed attempts are audit-logged.
- **Tokens**: access token (15 min) is kept **in memory only**, never in localStorage. The refresh token is random, stored **hashed**, sent as an
  `httpOnly`, `SameSite=Strict` cookie scoped to `/api/v1/auth`, and **rotates on every use**. Presenting an already-used token revokes all of that
  user's sessions (theft detection).
- **Authorisation**: role gates plus data scoping on every route (see 7.1). Medical leave is visible only to the student and the Director.
- **Input**: every body, query and parameter is validated with Zod; uploads are checked by file signature, size and count.
- **Files**: private bucket or directory, short-lived signed links, path-traversal protection for local storage, every document access audit-logged.
- **Transport and headers**: Helmet, CORS limited to `CORS_ORIGIN` with credentials. Use HTTPS in production (`NODE_ENV=production` enables secure cookies).
- **Exports**: audit-logged; CSV is formula-safe.
- **Known gaps**: a suspended user's access token stays valid until it expires (up to 15 minutes), though they cannot refresh it. There
  is no MFA, SSO, password change or reset yet.

---

## 11. Frontend

- Vite dev server on `:5173` proxies `/api` to `:4000`, keeping the API same-origin for the refresh cookie.
- `AuthContext` restores the session through the refresh cookie on page load. Concurrent refreshes share one request, which matters because
  refresh tokens rotate (a duplicate refresh would trigger reuse detection).
- Server state uses TanStack Query; filters live in the URL so filtered views can be shared.
- **Design**: chalk-white surfaces, deep pitch green, one whistle-yellow signal colour for "needs attention", Barlow Condensed for headings and
  numerals, Hanken Grotesk for body text; tokens are in `tailwind.config.js`.

| Route | Audience |
|---|---|
| `/login`, `/` (dashboard), `/notifications` | everyone |
| `/applications`, `/applications/new` (students), `/applications/:id` | all but Gym Trainer |
| `/my-sports`, `/my-gym` | Student |
| `/sports`, `/sports/:id`, `/sessions/new`, `/sessions/:id` | Director, HOD, Coach (sessions also open to a student's own) |
| `/competitions`, `/competitions/new`, `/competitions/:id` | Director, HOD, Coach |
| `/intelligence`, `/intelligence/athletes/:id` | Director, HOD |
| `/reports` | Director, HOD, Coach, Gym Trainer (tabs vary by role) |
| `/gym`, `/gym/exercises`, `/gym/athletes/:id`, `/gym/plans/new`, `/gym/plans/:id/edit`, `/gym/sessions/:id` | Gym staff, Director, HOD and Coach (read-only) |

---

## 12. Development guide

### Scripts
| Where | Command | Does |
|---|---|---|
| root | `npm run dev:web` / `npm run dev:api` | start a dev server |
| `apps/api` | `npm run dev` | API with auto-reload |
| `apps/api` | `npm run typecheck` | TypeScript check |
| `apps/api` | `npx prisma migrate dev --name <name>` | create and apply a migration after editing the schema |
| `apps/api` | `npm run db:seed` | load demo data (only fills what is missing) |
| `apps/api` | `npx prisma studio` | browse and edit data in a browser |
| `apps/api` | `npx prisma migrate reset` | wipe the database and reseed |
| `apps/web` | `npm run typecheck`, `npm run build` | check and production build |

### Conventions
- Validate input with Zod at the route; throw `HttpError` helpers (`notFound`, `forbidden`, `conflict`, `badRequest`).
- Put "which rows may this user see" in a shared scope helper, never inline in a route.
- Writes that change several things (status + record + notification + audit) go in one `prisma.$transaction`.
- Call `audit(...)` for every write that matters, and `notifyMany(...)` for user-visible changes.
- Use the IST helpers in `lib/time.ts` for anything shown to people.

### Adding a module
1. Add models to `schema.prisma`, then `npx prisma migrate dev`.
2. Create `modules/<name>/<name>.routes.ts`, using `authenticate` and role/scope checks, and mount it in `app.ts`.
3. Add types to `web/src/lib/types.ts`, a page under `web/src/pages/`, a route in `App.tsx` and a nav entry in `components/Layout.tsx`.
4. Type-check both apps.

### Academic years
There is **no screen for academic years yet**. The seed creates `2026-27` (1 Jul 2026 to 30 Jun 2027) as current. Before it ends, add the next
year and move the `isCurrent` flag using `npx prisma studio` (only one year should be current). Sports data is per academic year, so
re-enroll athletes for the new year.

---

## 13. Deployment checklist

Not yet done in this repository: production images, CI, hosting and backups. Before going live:

- [ ] Strong, unique `JWT_ACCESS_SECRET`; never commit `.env`.
- [ ] `NODE_ENV=production` (secure cookies on, seeding disabled); serve over **HTTPS**.
- [ ] Serve the built web app and the API from the **same domain** (the refresh cookie is `SameSite=Strict`), or change that setting deliberately.
- [ ] Managed PostgreSQL with automated backups; apply schema with `npx prisma migrate deploy` (not `migrate dev`).
- [ ] Set `STORAGE_DRIVER=s3` with a private bucket and least-privilege credentials (leave `S3_ENDPOINT` empty for AWS S3). If you deliberately keep `local`, back up `STORAGE_DIR`.
- [ ] Set `CORS_ORIGIN` to the real site; keep `trust proxy` correct for your reverse proxy so rate limiting sees real client IPs.
- [ ] Remove the demo users and change every default password.
- [ ] Centralised logging, error monitoring and uptime checks.
- [ ] Decide retention for the audit log and for uploaded medical documents.

---

## 14. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `P1000: Authentication failed ... user srm` | Another PostgreSQL is using port 5432 (common on Windows), or an old Docker volume has different credentials. Change the Docker port to `5433:5432`, set `DATABASE_URL` to port 5433, then `docker compose down -v` and `docker compose up -d`. |
| `pull access denied` or `401` pulling MinIO | MinIO is optional and no longer started by default; use the latest zip, where `docker compose up -d` starts only PostgreSQL and files are stored locally. |
| Uploads or approvals fail with `STORAGE_DRIVER=s3` | The bucket named in `S3_BUCKET` does not exist, or the credentials are wrong. Create the bucket and check the `S3_*` values. |
| A download link says it is invalid or has expired | Links last 5 minutes. Open the application again to get a fresh one. |
| `Environment variable not found: DATABASE_URL` | Run Prisma and API commands from `apps/api`, where `.env` lives. |
| API exits with a JWT secret error | `JWT_ACCESS_SECRET` must be at least 32 characters. |
| Login works, then you are signed out on refresh | You opened the API port instead of `http://localhost:5173`, so the cookie path does not match. |
| `npm install` fails on `argon2` | It needs build tools on some machines (Windows: Visual Studio C++ build tools; macOS: Xcode command-line tools). |
| "No current academic year is set" | No `AcademicYear` has `isCurrent = true`. Fix it in `npx prisma studio`. |
| "Too many records for these filters" | Competition Intelligence caps at 20,000 entries. Narrow by year or sport. |
| Tamil or other non-Latin names missing in a PDF | Known limitation of the standard PDF font. Use Excel or CSV. |

---

## 15. Roadmap

**Needed before real use**
- User management: create and deactivate users, import students and staff, assign HODs to sports (today only the seed creates users).
- Password change and reset; MFA and institutional SSO.
- Automated tests (access rules and workflows first, with integration tests against a real PostgreSQL), then CI.
- Deployment: production Docker images, hosting, backups, monitoring.

**From the original vision, not built yet**
- The ML service (FastAPI): for example injury or dropout risk and performance trends.
- Email and push notifications (only in-app today).
- Audit log viewer (entries are written but there is no screen).
- Android and iOS apps.

**Smaller gaps**
- Screens for editing a session's time and managing academic years.
- Student request-to-join for sports.
- Global search (lists have their own filters).
- A Unicode font for PDF reports.
- SQL-level aggregation for Competition Intelligence at larger scale.

---

*Owner: Department of Sports, SRM-KTR. Licence: to be decided by the department.*

### Approval letters and QR verification

Set `PUBLIC_WEB_URL` in `apps/api/.env` to the externally reachable HTTPS web origin before approving applications. Otherwise the first CORS origin is used. Localhost links only work on the host computer. Serve /verify through the SPA fallback and proxy /api to the API. Each letter keeps its original link.

Store authorized PNG or JPEG artwork outside public folders and source control. See `apps/api/.env.example` for private signature and stamp paths. The signature is applied only when the approving director's email matches APPROVAL_DIRECTOR_EMAIL. The stamp is shared across directors. Restart the API after configuration. Missing configuration leaves artwork off newly issued letters. Existing documents are unchanged.

Anyone with the QR link can check approval dates, reference and register number ending. The optional PDF check compares SHA-256 locally over HTTPS or localhost. Artwork and file matching do not provide certificate-based digital signing.

After building the API, run `node --test apps/api/test/approval.test.cjs` with Poppler on PATH to check QR decoding.
