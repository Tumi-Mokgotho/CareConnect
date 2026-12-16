# CareConnect

CareConnect is a clinic-focused medication and caregiver follow-up app. It uses a Node.js/Express server and PostgreSQL, with clinic workspaces that can be shared by multiple staff accounts. It does not use Firebase or demo records.

## Local setup

Requirements: Node.js 20 or newer and PostgreSQL 14 or newer.

1. Create a PostgreSQL database named `careconnect` and a database user with permission to use it.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` and a random `SESSION_SECRET` of at least 32 characters. Keep `.env` private.
3. Install the server packages with `npm install`.
4. Create the tables with `npm run db:migrate`.
5. Start CareConnect with `npm run dev` and open `http://localhost:3000`.
6. Register the first clinic account and enter its clinic name. That account becomes the clinic owner.

For a hosted PostgreSQL provider that requires TLS, set `PGSSL=true` and configure the provider's trusted certificate as required by that provider.

## Current functionality

- Account registration, sign-in, and sign-out use server-side PostgreSQL sessions and hashed passwords.
- Each clinic has a tenant boundary: all patient, medication, dose, alert, and SMS-log queries use the active clinic membership.
- Clinic owners can invite admins or staff; clinic admins can invite staff. Invitations are single-use links, expire after seven days, and the account email must match the invitation.
- Users who belong to multiple clinics can switch their active clinic from the sidebar.
- Only clinic owners and admins can add patients. Active clinic staff can view patients and record doses.
- Patient registration stores patient, caregiver, and medication records in one database transaction.
- Patient profiles can record a medication dose as taken or missed. Adherence uses recorded dose events, and a missed dose creates an in-app follow-up alert.
- Dashboard, patient list, alert list, and SMS history are loaded from the server API.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/active-clinic`
- `GET /api/clinics/members`, `GET /api/clinics/invitations`, `POST /api/clinics/invitations`, `POST /api/clinics/invitations/accept`
- `GET /api/patients`, `POST /api/patients`, `GET /api/patients/:id`
- `GET /api/patients/:id/dose-events`, `POST /api/patients/:id/dose-events`
- `GET /api/dashboard`, `GET /api/alerts`, `GET /api/sms-logs`
- `GET /api/health`

## Not connected yet

SMS delivery and automatic scheduled reminders are not configured. Dose events are currently recorded by clinic staff on the patient profile. The SMS log becomes useful after adding a messaging provider and a server-side reminder worker. Password recovery, member removal and role changes, email delivery/verification, subscription billing, and production deployment still need implementation.

Invitations are not emailed yet, and email ownership is not verified. An owner or admin creates a one-time link in the Team page and should share it through a trusted channel with the intended person. Configure `APP_BASE_URL` when deploying so invitation links use the public HTTPS address.
