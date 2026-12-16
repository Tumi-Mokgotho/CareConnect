# CareConnect

CareConnect is a browser-based medication and caregiver follow-up app. The app now uses a Node.js/Express server and PostgreSQL; it does not use Firebase or demo records.

## Local setup

Requirements: Node.js 20 or newer and PostgreSQL 14 or newer.

1. Create a PostgreSQL database named `careconnect` and a database user with permission to use it.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` and a random `SESSION_SECRET` of at least 32 characters. Keep `.env` private.
3. Install the server packages with `npm install`.
4. Create the tables with `npm run db:migrate`.
5. Start CareConnect with `npm run dev` and open `http://localhost:3000`.
6. Register the first clinic account from the sign-in page.

For a hosted PostgreSQL provider that requires TLS, set `PGSSL=true` and configure the provider's trusted certificate as required by that provider.

## Current functionality

- Account registration, sign-in, and sign-out use server-side PostgreSQL sessions and hashed passwords.
- Each account can view and manage only the patients it created.
- Patient registration stores patient, caregiver, and medication records in one database transaction.
- Patient profiles can record a medication dose as taken or missed. Adherence uses recorded dose events, and a missed dose creates an in-app follow-up alert.
- Dashboard, patient list, alert list, and SMS history are loaded from the server API.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/patients`, `POST /api/patients`, `GET /api/patients/:id`
- `GET /api/patients/:id/dose-events`, `POST /api/patients/:id/dose-events`
- `GET /api/dashboard`, `GET /api/alerts`, `GET /api/sms-logs`
- `GET /api/health`

## Not connected yet

SMS delivery and automatic scheduled reminders are not configured. Dose events are currently recorded by clinic staff on the patient profile. The SMS log becomes useful after adding a messaging provider and a server-side reminder worker. Password recovery, staff invitations, and shared clinic roles also need a later implementation before broader deployment.

The current account model isolates patient records per account. If multiple staff members need to share one clinic's records, introduce clinic and membership tables before inviting additional users.
