CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clinics (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  time_zone TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  missed_dose_grace_minutes SMALLINT NOT NULL DEFAULT 30
    CONSTRAINT clinics_missed_dose_grace_minutes_check CHECK (missed_dose_grace_minutes BETWEEN 5 AND 180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE clinics ADD COLUMN IF NOT EXISTS time_zone TEXT NOT NULL DEFAULT 'Africa/Johannesburg';
ALTER TABLE clinics ADD COLUMN IF NOT EXISTS missed_dose_grace_minutes SMALLINT NOT NULL DEFAULT 30;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'clinics'::regclass AND conname = 'clinics_missed_dose_grace_minutes_check'
  ) THEN
    ALTER TABLE clinics ADD CONSTRAINT clinics_missed_dose_grace_minutes_check
      CHECK (missed_dose_grace_minutes BETWEEN 5 AND 180);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS clinics_creator_idx ON clinics(created_by_user_id);

CREATE TABLE IF NOT EXISTS clinic_memberships (
  clinic_id BIGINT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'staff')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, user_id)
);
CREATE INDEX IF NOT EXISTS clinic_memberships_user_idx ON clinic_memberships(user_id, status);

CREATE TABLE IF NOT EXISTS patients (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id BIGINT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 160),
  age SMALLINT NOT NULL CHECK (age BETWEEN 0 AND 125),
  phone TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE patients ADD COLUMN IF NOT EXISTS clinic_id BIGINT REFERENCES clinics(id) ON DELETE CASCADE;

-- If an earlier single-account database exists, create one clinic for each original account.
INSERT INTO clinics (name, created_by_user_id)
SELECT left(u.name || ' Clinic', 160), u.id
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM clinic_memberships cm WHERE cm.user_id = u.id);

INSERT INTO clinic_memberships (clinic_id, user_id, role)
SELECT c.id, c.created_by_user_id, 'owner'
FROM clinics c
ON CONFLICT (clinic_id, user_id) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'patients' AND column_name = 'owner_user_id'
  ) THEN
    EXECUTE 'UPDATE patients p SET clinic_id = cm.clinic_id FROM clinic_memberships cm WHERE cm.user_id = p.owner_user_id AND cm.role = ''owner'' AND p.clinic_id IS NULL';
  END IF;
END $$;

ALTER TABLE patients ALTER COLUMN clinic_id SET NOT NULL;
DROP INDEX IF EXISTS patients_owner_created_idx;
ALTER TABLE patients DROP COLUMN IF EXISTS owner_user_id;
CREATE INDEX IF NOT EXISTS patients_clinic_created_idx ON patients(clinic_id, created_at DESC);

CREATE TABLE IF NOT EXISTS caregivers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  relationship TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS caregivers_patient_idx ON caregivers(patient_id);

CREATE TABLE IF NOT EXISTS medications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  dosage TEXT NOT NULL,
  scheduled_time TIME NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS medications_patient_idx ON medications(patient_id, active);

CREATE TABLE IF NOT EXISTS medication_schedule_times (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  medication_id BIGINT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  scheduled_time TIME NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (medication_id, scheduled_time)
);
CREATE INDEX IF NOT EXISTS medication_schedule_times_medication_idx
  ON medication_schedule_times(medication_id, scheduled_time);

INSERT INTO medication_schedule_times (medication_id, scheduled_time)
SELECT m.id, m.scheduled_time FROM medications m
ON CONFLICT (medication_id, scheduled_time) DO NOTHING;

CREATE TABLE IF NOT EXISTS dose_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  medication_id BIGINT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'missed')),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (medication_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS dose_events_patient_time_idx ON dose_events(patient_id, scheduled_for DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  dose_event_id BIGINT REFERENCES dose_events(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS alerts_patient_status_idx ON alerts(patient_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS sms_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  caregiver_id BIGINT REFERENCES caregivers(id) ON DELETE SET NULL,
  recipient_phone TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'failed')),
  provider_message_id TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sms_logs_patient_created_idx ON sms_logs(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clinic_invitations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id BIGINT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clinic_invitations_clinic_idx ON clinic_invitations(clinic_id, created_at DESC);
