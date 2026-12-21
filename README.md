# CareConnect

CareConnect is a clinic-focused medication and caregiver follow-up app. It uses a Node.js/Express server and PostgreSQL, with clinic workspaces that can be shared by multiple staff accounts. It does not use Firebase or demo records.

## Local setup

Requirements: Node.js 20 or newer and PostgreSQL 14 or newer. Production should use a managed PostgreSQL service.

1. Install PostgreSQL and create a database named `careconnect`.
2. Copy `.env.example` to `.env`, set `DATABASE_URL` to match your PostgreSQL host, port, user, password, and database, and set a random `SESSION_SECRET` of at least 32 characters. Keep `.env` private.
3. Install the server packages with `npm install`.
4. Create or update the tables with `npm run db:migrate`.
5. Start CareConnect with `npm run dev` and open `http://localhost:3000`.
6. Register the first clinic account and enter its clinic name. That account becomes the clinic owner.

Each clinic has a time zone and missed-dose grace period. Defaults are `Africa/Johannesburg` and 30 minutes. Owners and admins can change these under Team → Dose follow-up settings. The scheduler checks every minute and creates a missed-dose event and in-app follow-up alert when an active medication's dose has not been recorded by the end of its grace period. Dose times are treated as daily local clinic times. SMS delivery and patient reminders still require a messaging provider.

For a hosted PostgreSQL provider that requires TLS, set `PGSSL=true` and configure the provider's trusted certificate as required by that provider.

## Current functionality

- Account registration, sign-in, and sign-out use server-side PostgreSQL sessions and hashed passwords.
- Each clinic has a tenant boundary: all patient, medication, dose, alert, and SMS-log queries use the active clinic membership.
- Clinic owners can invite admins or staff; clinic admins can invite staff. Invitations are single-use links, expire after seven days, and the account email must match the invitation.
- Users who belong to multiple clinics can switch their active clinic from the sidebar.
- Only clinic owners and admins can add patients. Active clinic staff can view patients and record doses.
- Patient registration stores patient, caregiver, and medication records in one database transaction.
- Clinic owners and admins can edit patient details, caregiver contacts, and medication times. Deactivated medications remain in the record so past dose history is retained.
- Each medication can have up to eight daily dose times. Patient profiles show each dose time separately and allow staff to record it as taken or missed.
- Adherence uses recorded dose events, and a missed dose creates an in-app follow-up alert.
- A background scheduler checks active daily medication schedules every minute. When a dose remains unrecorded past the clinic's grace period, it records one missed event and creates one in-app alert.
- Clinic owners and admins can set the clinic time zone and missed-dose grace period under Team → Dose follow-up settings.
- Dashboard, patient list, alert list, and SMS history are loaded from the server API.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/active-clinic`
- `GET /api/clinics/members`, `GET /api/clinics/invitations`, `POST /api/clinics/invitations`, `POST /api/clinics/invitations/accept`
- `GET /api/clinics/settings`, `PATCH /api/clinics/settings`
- `GET /api/patients`, `POST /api/patients`, `GET /api/patients/:id`, `PUT /api/patients/:id`
- `GET /api/patients/:id/dose-events`, `POST /api/patients/:id/dose-events`
- `GET /api/dashboard`, `GET /api/alerts`, `PATCH /api/alerts/:id/resolve`, `GET /api/sms-logs`
- `GET /api/health`

## Not connected yet

SMS delivery and reminder SMS are not configured. The scheduler currently creates in-app missed-dose events and alerts; connecting a messaging provider is needed to send patient or caregiver SMS. Password recovery, member removal and role changes, email delivery/verification, subscription billing, and production deployment still need implementation.

Invitations are not emailed yet, and email ownership is not verified. An owner or admin creates a one-time link in the Team page and should share it through a trusted channel with the intended person. Configure `APP_BASE_URL` when deploying so invitation links use the public HTTPS address.

## Project handoff

For the project purpose, end-to-end workflow, current implementation status, and remaining work, see [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md).
