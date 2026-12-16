const express = require('express');
const pool = require('../db/pool');
const { requireAuth, requireClinicRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const patientSelect = `
  SELECT p.id, p.full_name AS name, p.age, p.phone, p.preferred_language AS language,
    p.created_at AS "createdAt",
    COUNT(DISTINCT m.id)::int AS medications,
    COALESCE(ROUND(100.0 * COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'taken') /
      NULLIF(COUNT(DISTINCT d.id) FILTER (WHERE d.status IN ('taken', 'missed')), 0)), 0)::int AS adherence,
    CASE
      WHEN COUNT(DISTINCT d.id) FILTER (WHERE d.status IN ('taken', 'missed')) = 0 THEN 'no history'
      WHEN COALESCE(100.0 * COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'taken') /
        NULLIF(COUNT(DISTINCT d.id) FILTER (WHERE d.status IN ('taken', 'missed')), 0), 0) < 50 THEN 'high risk'
      WHEN COALESCE(100.0 * COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'taken') /
        NULLIF(COUNT(DISTINCT d.id) FILTER (WHERE d.status IN ('taken', 'missed')), 0), 0) < 80 THEN 'needs follow-up'
      ELSE 'on track'
    END AS status,
    cg.name AS caregiver
  FROM patients p
  LEFT JOIN medications m ON m.patient_id = p.id AND m.active = true
  LEFT JOIN dose_events d ON d.patient_id = p.id AND d.scheduled_for >= now() - interval '7 days'
  LEFT JOIN caregivers cg ON cg.patient_id = p.id AND cg.is_primary = true
`;

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(`${patientSelect} WHERE p.clinic_id = $1
      GROUP BY p.id, cg.name ORDER BY p.created_at DESC`, [req.clinic.id]);
    res.json({ patients: result.rows });
  } catch (error) { next(error); }
});

router.post('/', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  const body = req.body || {};
  const name = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const age = Number(body.age);
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const language = typeof body.language === 'string' ? body.language : 'en';
  const caregiverName = typeof body.caregiverName === 'string' ? body.caregiverName.trim() : '';
  const caregiverPhone = typeof body.caregiverPhone === 'string' ? body.caregiverPhone.trim() : '';
  const caregiverRelation = typeof body.caregiverRelation === 'string' ? body.caregiverRelation.trim() : '';
  const backupName = typeof body.backupCaregiver === 'string' ? body.backupCaregiver.trim() : '';
  const medications = Array.isArray(body.medications) ? body.medications : [];

  if (name.length < 1 || name.length > 160 || !Number.isInteger(age) || age < 0 || age > 125 || phone.length < 5 || phone.length > 40) {
    return res.status(400).json({ error: 'Enter a valid patient name, age, and phone number.' });
  }
  if (!caregiverName || caregiverName.length > 160 || caregiverPhone.length < 5 || caregiverPhone.length > 40) {
    return res.status(400).json({ error: 'Enter a caregiver name and valid phone number.' });
  }
  if (!medications.length || medications.length > 30 || medications.some(m =>
    !m || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 160 ||
    typeof m.dosage !== 'string' || !m.dosage.trim() || m.dosage.length > 120 ||
    typeof m.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time))) {
    return res.status(400).json({ error: 'Add at least one medication with a name, dosage, and valid time.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const patientResult = await client.query(
      `INSERT INTO patients (clinic_id, full_name, age, phone, preferred_language)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [req.clinic.id, name, age, phone, language.slice(0, 12)]
    );
    const patientId = patientResult.rows[0].id;
    await client.query(
      `INSERT INTO caregivers (patient_id, name, phone, relationship, is_primary)
       VALUES ($1, $2, $3, $4, true)`,
      [patientId, caregiverName, caregiverPhone, caregiverRelation || 'Caregiver']
    );
    if (backupName) {
      await client.query(
        `INSERT INTO caregivers (patient_id, name, phone, relationship, is_primary)
         VALUES ($1, $2, NULL, 'Backup caregiver', false)`,
        [patientId, backupName]
      );
    }
    for (const medication of medications) {
      await client.query(
        'INSERT INTO medications (patient_id, name, dosage, scheduled_time) VALUES ($1, $2, $3, $4)',
        [patientId, medication.name.trim(), medication.dosage.trim(), medication.time]
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ id: patientId, message: 'Patient saved.' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally { client.release(); }
});

router.get('/:id', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Patient not found.' });
  try {
    const result = await pool.query(
      `SELECT p.id, p.full_name AS name, p.age, p.phone, p.preferred_language AS language,
        p.created_at AS "createdAt",
        COALESCE((SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'dosage', m.dosage,
          'time', to_char(m.scheduled_time, 'HH24:MI'), 'status', 'pending') ORDER BY m.scheduled_time)
          FROM medications m WHERE m.patient_id = p.id AND m.active = true), '[]'::json) AS medications,
        COALESCE((SELECT json_agg(json_build_object('name', c.name, 'phone', c.phone,
          'relationship', c.relationship, 'primary', c.is_primary) ORDER BY c.is_primary DESC)
          FROM caregivers c WHERE c.patient_id = p.id), '[]'::json) AS caregivers,
        COALESCE((SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE d.status = 'taken') /
          NULLIF(COUNT(*) FILTER (WHERE d.status IN ('taken', 'missed')), 0))::int
          FROM dose_events d WHERE d.patient_id = p.id AND d.scheduled_for >= now() - interval '7 days'), 0) AS adherence,
        (SELECT COUNT(*)::int FROM dose_events d WHERE d.patient_id = p.id
          AND d.scheduled_for >= now() - interval '7 days' AND d.status IN ('taken', 'missed')) AS dose_count,
        (SELECT COUNT(*)::int FROM alerts a WHERE a.patient_id = p.id AND a.status = 'open') AS open_alerts
       FROM patients p WHERE p.id = $1 AND p.clinic_id = $2`,
      [req.params.id, req.clinic.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Patient not found.' });
    res.json({ patient: result.rows[0] });
  } catch (error) { next(error); }
});

router.get('/:id/dose-events', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Patient not found.' });
  try {
    const result = await pool.query(`SELECT d.id, d.medication_id AS "medicationId", m.name AS "medicationName",
        d.status, d.scheduled_for AS "scheduledFor", d.confirmed_at AS "confirmedAt"
      FROM dose_events d JOIN medications m ON m.id = d.medication_id
      JOIN patients p ON p.id = d.patient_id
      WHERE d.patient_id = $1 AND p.clinic_id = $2 AND d.scheduled_for >= now() - interval '7 days'
      ORDER BY d.scheduled_for DESC LIMIT 100`, [req.params.id, req.clinic.id]);
    res.json({ events: result.rows });
  } catch (error) { next(error); }
});

router.post('/:id/dose-events', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Patient not found.' });
  const medicationId = req.body?.medicationId;
  const status = req.body?.status;
  const scheduledFor = new Date(req.body?.scheduledFor);
  if (!/^\d+$/.test(String(medicationId)) || !['taken', 'missed'].includes(status) ||
      Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: 'Provide a medication, dose status, and valid scheduled time.' });
  }

  const client = await pool.connect();
  try {
    const medication = await client.query(`SELECT m.id FROM medications m JOIN patients p ON p.id = m.patient_id
      WHERE m.id = $1 AND p.id = $2 AND p.clinic_id = $3 AND m.active = true`,
    [medicationId, req.params.id, req.clinic.id]);
    if (!medication.rowCount) return res.status(404).json({ error: 'Medication not found.' });
    await client.query('BEGIN');
    const event = await client.query(`INSERT INTO dose_events (patient_id, medication_id, scheduled_for, status, confirmed_at)
      VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'taken' THEN now() ELSE NULL END)
      ON CONFLICT (medication_id, scheduled_for) DO UPDATE SET status = EXCLUDED.status, confirmed_at = EXCLUDED.confirmed_at
      RETURNING id`, [req.params.id, medicationId, scheduledFor.toISOString(), status]);
    if (status === 'missed') {
      await client.query(`INSERT INTO alerts (patient_id, dose_event_id, message)
        SELECT $1, $2, 'Missed dose needs caregiver follow-up.'
        WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE dose_event_id = $2 AND status = 'open')`,
      [req.params.id, event.rows[0].id]);
    } else {
      await client.query(`UPDATE alerts SET status = 'resolved', resolved_at = now()
        WHERE dose_event_id = $1 AND status = 'open'`, [event.rows[0].id]);
    }
    await client.query('COMMIT');
    res.status(201).json({ id: event.rows[0].id, status });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally { client.release(); }
});

module.exports = router;
