# CareConnect — Developer Handoff

**Status:** Local development MVP / early SaaS foundation  
**Last updated:** 22 December 2026

## Project overview

CareConnect is a clinic-focused web application for keeping patient and caregiver contact details, medication schedules, dose records, and follow-up alerts together. Clinic staff record whether scheduled doses were taken or missed. When a dose remains unrecorded after the clinic's configured grace period, the server records it as missed and creates an in-app alert for follow-up.

The current version is intended for clinic staff and administrators. Patients and caregivers do not have their own accounts, and the system does not send SMS messages. It supports medication tracking and follow-up; it does not provide diagnosis or treatment recommendations.

The database and access model support multiple clinics and clinic memberships. This is a foundation for a SaaS product, but the app is not production-ready: hosting, billing, account recovery, email delivery, automated tests, and several operational and privacy features remain.

## Problem and proposal

Medication times and follow-up can be difficult for a clinic to track across patients, caregivers, and staff. CareConnect gives clinic staff one place to:

- Keep patient, caregiver, medication, and dose-schedule records.
- Record dose outcomes as taken or missed.
- Surface missed doses as in-app alerts that staff can follow up.
- Share a clinic workspace with staff while keeping clinic records separated.

## How the system works

1. A clinic owner registers, creates a clinic workspace, and becomes its owner.
2. The owner or an admin can invite staff or another admin. The invitation link is currently shared manually; no email is sent.
3. An owner or admin adds a patient, caregiver details, medications, and one or more daily dose times (up to eight per medication).
4. Clinic staff open the patient profile and record each dose as taken or missed.
5. A server-side scheduler checks active schedules every minute using the clinic's time zone.
6. If no event has been recorded by the end of the clinic's grace period, the scheduler records one missed dose and creates one in-app alert.
7. Staff review the alert and can mark it resolved.

```mermaid
flowchart TD
    A[Owner creates account and clinic] --> B[Set clinic time zone and grace period]
    B --> C[Invite staff with a one-time link]
    B --> D[Add patient, caregiver, medication and dose times]
    C --> E[Staff signs in to the clinic]
    D --> E
    E --> F{Dose outcome}
    F -->|Taken| G[Staff records taken]
    F -->|Missed| H[Staff records missed]
    F -->|No event before grace period| I[Scheduler records missed dose]
    H --> J[In-app follow-up alert]
    I --> J
    J --> K[Staff follows up and resolves alert]
```

## Roles

| Role | Current permissions |
| --- | --- |
| Owner | Manage clinic settings and invitations; add and edit patients; use clinic workflows. |
| Admin | Manage clinic settings and invitations; add and edit patients; use clinic workflows. Admins can invite staff only. |
| Staff | View clinic patients and record doses. |

Changing or removing an existing member's role is not implemented yet.

## What is already implemented

- **Accounts:** Registration, sign-in, sign-out, bcrypt password hashes, and PostgreSQL-backed sessions.
- **Clinic workspaces:** A user can belong to multiple clinics and switch the active clinic. Patient and related data queries are scoped to the active clinic.
- **Invitations:** Single-use, seven-day invitation links with a hashed token and an email match when accepted. Links must be shared through another channel.
- **Patient records:** Patient details, caregiver contacts, medication name and dosage, and daily schedule times.
- **Medication schedules:** Up to eight daily times per medication. Editing a patient can update medication details and times; removed medications are deactivated so dose history remains.
- **Dose tracking:** Staff manually record taken or missed outcomes from the patient profile.
- **Missed-dose follow-up:** A configurable clinic time zone and grace period (5–180 minutes; default 30). A background scheduler creates a missed event and in-app alert for overdue, unrecorded doses.
- **Dashboard and pages:** Dashboard counts and schedule, patient list and profiles, patient add/edit form, alert list and resolution, team/invitation settings, and SMS-log history view.
- **Baseline protections:** Role checks, parameterized database queries, hashed passwords, HTTP-only session cookies, login/registration rate limits, Helmet headers, and same-origin checks for write requests.

The local PostgreSQL connection and schema migration were confirmed during development, and the patient and dose/alert flows were exercised through the UI. There is currently no automated test suite or test command configured.

## What remains to be done

### Recommended before production

1. **Add automated tests and CI.** Cover authentication, role permissions, tenant isolation, patient edits, dose recording, scheduler behavior, and time-zone/daylight-saving boundaries.
2. **Review security and privacy.** Add a security review, access/audit history for health-related records, data retention and deletion/export rules, and incident-handling procedures. Confirm the legal and privacy requirements for the deployment region before using real patient data.
3. **Deploy and operate it safely.** Select a host and managed PostgreSQL service; configure HTTPS, production secrets, backups and restore checks, monitoring, and error reporting. Set `NODE_ENV=production`, `APP_BASE_URL`, and the database connection appropriately.
4. **Harden scheduled processing for scale.** The current scheduler runs inside the web server process. For multiple production instances, move it to a dedicated worker or durable job system and add operational visibility and recovery behavior.

### Product features still missing

- **SMS delivery:** No SMS provider or sending code is connected. The current SMS page/table is a history surface, not a working messaging integration. Add provider setup, consent and opt-out handling, message templates, delivery callbacks, retry rules, and cost controls before sending messages.
- **Email and account recovery:** Invitation email, email verification, and password reset are not implemented.
- **Team administration:** Change member roles, suspend/remove members, and revoke outstanding invitations.
- **SaaS functions:** Subscription plans, billing, tenant self-service, and a public production onboarding flow.
- **Additional product polish:** Review accessibility, responsive layouts, validation and error states, and define clinic workflows with intended users.

## Technical architecture

- **Frontend:** Static HTML pages, shared `style.css`, and shared `script.js`. The browser calls the same-origin JSON API using cookie sessions.
- **Backend:** Node.js 20+ with Express.
- **Database:** PostgreSQL, accessed through the `pg` package. `server/src/db/schema.sql` is the idempotent schema/migration source executed by `npm run db:migrate`.
- **Authentication:** Express sessions stored in PostgreSQL through `connect-pg-simple`; passwords are hashed with bcryptjs.
- **Scheduler:** `server/src/services/dose-scheduler.js`, started by the server and checked every minute.
- **No Firebase:** The current backend uses Node.js and PostgreSQL.

### Key files

```text
/
├── index.html                 Sign-in, registration, and invitation entry
├── dashboard.html             Clinic dashboard
├── patients.html              Patient list
├── add-patient.html           Add/edit patient form
├── profile.html               Patient profile and dose recording
├── alerts.html                Missed-dose follow-up alerts
├── team.html                  Members, invitations, clinic settings
├── sms-log.html               SMS history view
├── script.js                  Frontend behavior and API calls
├── style.css                  Shared styling
├── scripts/
│   └── configure-postgres.ps1 Windows helper for local PostgreSQL on port 5433
└── server/src/
    ├── server.js              Express setup, sessions, security middleware, routes
    ├── middleware/auth.js     Session, active-clinic, and role checks
    ├── db/
    │   ├── pool.js            PostgreSQL pool
    │   ├── schema.sql         Database schema and repeatable migration SQL
    │   └── migrate.js         Migration runner
    ├── routes/
    │   ├── auth.js            Registration, login, logout, active clinic
    │   ├── clinics.js         Settings, membership, invitations
    │   ├── patients.js        Patient, medication, and dose-event endpoints
    │   ├── dashboard.js       Dashboard summary data
    │   ├── alerts.js          Alert list and resolution
    │   └── sms-logs.js        SMS-log listing
    └── services/
        └── dose-scheduler.js  Overdue dose processing
```

## Data model

The core tables are:

- `users`, `clinics`, and `clinic_memberships` for accounts, clinic tenants, and roles.
- `clinic_invitations` for hashed, expiring invitation tokens.
- `patients` and `caregivers` for clinic records and contacts.
- `medications` and `medication_schedule_times` for prescriptions entered by clinic staff and daily times.
- `dose_events` for taken/missed events. A unique medication/scheduled-time constraint helps prevent duplicate events.
- `alerts` for follow-up status.
- `sms_logs` for future/provider-backed message history.

The PostgreSQL session store also creates/uses a `user_sessions` table.

## API overview

All endpoints below are mounted under `/api`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/active-clinic`, `POST /auth/logout` |
| Clinics | `GET /clinics/invitation?token=…`, `GET/PATCH /clinics/settings`, `GET /clinics/members`, `GET/POST /clinics/invitations`, `POST /clinics/invitations/accept` |
| Patients | `GET/POST /patients`, `GET/PUT /patients/:id`, `GET/POST /patients/:id/dose-events` |
| Dashboard | `GET /dashboard` |
| Alerts | `GET /alerts`, `PATCH /alerts/:id/resolve` |
| SMS logs | `GET /sms-logs` |
| Health | `GET /health` |

See the route files under `server/src/routes` for request validation and response shapes.

## Local development setup

### Requirements

- Node.js 20 or newer.
- PostgreSQL 14 or newer.
- A local database named `careconnect`.

### Run it

1. Install dependencies: `npm install`.
2. Create a local `.env` file from `.env.example`.
3. Set `DATABASE_URL` to the local PostgreSQL connection and `SESSION_SECRET` to a random value at least 32 characters long.
4. Create the database if it does not exist.
5. Apply the schema: `npm run db:migrate`.
6. Start the development server: `npm run dev`.
7. Open `http://localhost:3000`, register the first account, and enter the clinic name. The first account becomes owner.

The checked-in `.env.example` uses port 5432. The Windows helper `scripts/configure-postgres.ps1` is specific to the local setup used during development and connects to port 5433; adjust the database URL if the PostgreSQL service uses a different port. Never commit `.env`, real credentials, or local database files.

`npm run db:start` starts the optional PGlite development database service on port 5432. Use either a correctly configured database service or the native PostgreSQL instance; do not assume this optional process is the user's configured PostgreSQL server.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` for production cookie/proxy behavior. |
| `PORT` | HTTP server port; defaults to 3000. |
| `APP_BASE_URL` | Base URL used when generating clinic invitation links. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `SESSION_SECRET` | Random secret, at least 32 characters; required at server startup. |
| `PGSSL` | Optional TLS switch for supported hosted database setup; see `server/src/db/pool.js`. |

## Important implementation notes for the next programmer

- Keep every patient, medication, dose, alert, and clinic query scoped to `req.clinic.id` (directly or through a patient ownership join). Tenant isolation is a core requirement.
- Preserve dose history when editing medications. Current behavior deactivates removed medications rather than deleting their history.
- Dose schedules are daily local clinic times. Keep clinic time-zone conversion consistent in the dashboard, profile, and scheduler, especially around daylight-saving transitions.
- The scheduler only creates an in-app missed event and alert. It does not contact a patient or caregiver.
- Do not treat the current MVP as production-ready for real health data until deployment, access/audit, privacy, backup, and security requirements have been reviewed and implemented.
