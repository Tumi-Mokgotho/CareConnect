const express = require('express');
const pool = require('../db/pool');
const { requireAuth, requireClinicRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

function validMedicationEntries(medications) {
  return Array.isArray(medications) && medications.length >= 1 && medications.length <= 30 &&
    medications.every(medication => medication &&
      (medication.id == null || /^\d+$/.test(String(medication.id))) &&
      typeof medication.name === 'string' && medication.name.trim().length > 0 && medication.name.length <= 160 &&
      typeof medication.dosage === 'string' && medication.dosage.trim().length > 0 && medication.dosage.length <= 120 &&
      Array.isArray(medication.times) && medication.times.length >= 1 && medication.times.length <= 8 &&
      new Set(medication.times).size === medication.times.length &&
      medication.times.every(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)));
}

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
  if (!validMedicationEntries(medications)) {
    return res.status(400).json({ error: 'Add each medication with a name, dosage, and one to eight different daily dose times.' });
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
      const savedMedication = await client.query(
        'INSERT INTO medications (patient_id, name, dosage, scheduled_time) VALUES ($1, $2, $3, $4) RETURNING id',
        [patientId, medication.name.trim(), medication.dosage.trim(), medication.times[0]]
      );
      for (const time of medication.times) {
        await client.query('INSERT INTO medication_schedule_times (medication_id, scheduled_time) VALUES ($1, $2)',
          [savedMedication.rows[0].id, time]);
      }
    }
    await client.query('COMMIT');
    res.status(201).json({ id: patientId, message: 'Patient saved.' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally { client.release(); }
});

router.put('/:id', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Patient not found.' });
  const body = req.body || {};
  const name = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const age = Number(body.age);
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const language = typeof body.language === 'string' ? body.language : 'en';
  const caregiverName = typeof body.caregiverName === 'string' ? body.caregiverName.trim() : '';
  const caregiverPhone = typeof body.caregiverPhone === 'string' ? body.caregiverPhone.trim() : '';
  const caregiverRelation = typeof body.caregiverRelation === 'string' ? body.caregiverRelation.trim() : '';
  const backupName = typeof body.backupCaregiver === 'string' ? body.backupCaregiver.trim() : '';
  const medications = body.medications;

  if (name.length < 1 || name.length > 160 || !Number.isInteger(age) || age < 0 || age > 125 || phone.length < 5 || phone.length > 40) {
    return res.status(400).json({ error: 'Enter a valid patient name, age, and phone number.' });
  }
  if (!caregiverName || caregiverName.length > 160 || caregiverPhone.length < 5 || caregiverPhone.length > 40 || backupName.length > 160) {
    return res.status(400).json({ error: 'Enter a primary caregiver name and valid phone number.' });
  }
  if (!validMedicationEntries(medications)) {
    return res.status(400).json({ error: 'Add each medication with a name, dosage, and one to eight different daily dose times.' });
  }
  const requestedIds = medications.filter(medication => medication.id != null).map(medication => String(medication.id));
  if (new Set(requestedIds).size !== requestedIds.length) {
    return res.status(400).json({ error: 'A medication was included more than once.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const patient = await client.query('SELECT id FROM patients WHERE id = $1 AND clinic_id = $2 FOR UPDATE',
      [req.params.id, req.clinic.id]);
    if (!patient.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Patient not found.' });
    }
    const existingMedications = await client.query(`SELECT id FROM medications
      WHERE patient_id = $1 AND active = true FOR UPDATE`, [req.params.id]);
    const existingIds = new Set(existingMedications.rows.map(medication => String(medication.id)));
    if (requestedIds.some(id => !existingIds.has(id))) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'One of the selected medications is no longer active for this patient.' });
    }

    await client.query(`UPDATE patients SET full_name = $1, age = $2, phone = $3,
      preferred_language = $4, updated_at = now() WHERE id = $5 AND clinic_id = $6`,
    [name, age, phone, language.slice(0, 12), req.params.id, req.clinic.id]);

    const primaryCaregiver = await client.query(`UPDATE caregivers SET name = $1, phone = $2,
      relationship = $3 WHERE patient_id = $4 AND is_primary = true RETURNING id`,
    [caregiverName, caregiverPhone, caregiverRelation || 'Caregiver', req.params.id]);
    if (!primaryCaregiver.rowCount) {
      await client.query(`INSERT INTO caregivers (patient_id, name, phone, relationship, is_primary)
        VALUES ($1, $2, $3, $4, true)`,
      [req.params.id, caregiverName, caregiverPhone, caregiverRelation || 'Caregiver']);
    }

    const backup = await client.query(`SELECT id FROM caregivers WHERE patient_id = $1
      AND is_primary = false AND relationship = 'Backup caregiver' ORDER BY id LIMIT 1 FOR UPDATE`, [req.params.id]);
    if (backupName && backup.rowCount) {
      await client.query('UPDATE caregivers SET name = $1 WHERE id = $2', [backupName, backup.rows[0].id]);
    } else if (backupName) {
      await client.query(`INSERT INTO caregivers (patient_id, name, phone, relationship, is_primary)
        VALUES ($1, $2, NULL, 'Backup caregiver', false)`, [req.params.id, backupName]);
    } else if (backup.rowCount) {
      await client.query('DELETE FROM caregivers WHERE id = $1', [backup.rows[0].id]);
    }

    for (const medication of medications) {
      let medicationId = medication.id;
      if (medicationId != null) {
        await client.query(`UPDATE medications SET name = $1, dosage = $2, scheduled_time = $3
          WHERE id = $4 AND patient_id = $5`,
        [medication.name.trim(), medication.dosage.trim(), medication.times[0], medicationId, req.params.id]);
        await client.query('DELETE FROM medication_schedule_times WHERE medication_id = $1', [medicationId]);
      } else {
        const saved = await client.query(`INSERT INTO medications (patient_id, name, dosage, scheduled_time)
          VALUES ($1, $2, $3, $4) RETURNING id`,
        [req.params.id, medication.name.trim(), medication.dosage.trim(), medication.times[0]]);
        medicationId = saved.rows[0].id;
      }
      for (const time of medication.times) {
        await client.query('INSERT INTO medication_schedule_times (medication_id, scheduled_time) VALUES ($1, $2)',
          [medicationId, time]);
      }
    }

    const deactivatedIds = existingMedications.rows.map(medication => String(medication.id))
      .filter(id => !requestedIds.includes(id));
    if (deactivatedIds.length) {
      await client.query('UPDATE medications SET active = false WHERE id = ANY($1::bigint[]) AND patient_id = $2',
        [deactivatedIds, req.params.id]);
      await client.query('DELETE FROM medication_schedule_times WHERE medication_id = ANY($1::bigint[])',
        [deactivatedIds]);
    }

    await client.query('COMMIT');
    res.json({ id: req.params.id, message: 'Patient details and medication schedules saved.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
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
          'times', COALESCE((SELECT json_agg(json_build_object('id', st.id,
            'time', to_char(st.scheduled_time, 'HH24:MI')) ORDER BY st.scheduled_time)
            FROM medication_schedule_times st WHERE st.medication_id = m.id), '[]'::json),
          'status', 'pending') ORDER BY m.scheduled_time)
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
        d.status, d.scheduled_for AS "scheduledFor",
        to_char(d.scheduled_for AT TIME ZONE c.time_zone, 'YYYY-MM-DD HH24:MI') AS "scheduledLocal",
        d.confirmed_at AS "confirmedAt"
      FROM dose_events d JOIN medications m ON m.id = d.medication_id
      JOIN patients p ON p.id = d.patient_id
      JOIN clinics c ON c.id = p.clinic_id
      WHERE d.patient_id = $1 AND p.clinic_id = $2 AND d.scheduled_for >= now() - interval '7 days'
      ORDER BY d.scheduled_for DESC LIMIT 100`, [req.params.id, req.clinic.id]);
    res.json({ events: result.rows });
  } catch (error) { next(error); }
});

router.post('/:id/dose-events', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Patient not found.' });
  const medicationId = req.body?.medicationId;
  const scheduleTimeId = req.body?.scheduleTimeId;
  const status = req.body?.status;
  if (!/^\d+$/.test(String(medicationId)) || !/^\d+$/.test(String(scheduleTimeId)) || !['taken', 'missed'].includes(status)) {
    return res.status(400).json({ error: 'Provide a medication, scheduled dose time, and valid dose status.' });
  }

  const client = await pool.connect();
  try {
    const medication = await client.query(`SELECT m.id, st.id AS schedule_time_id,
        ((now() AT TIME ZONE c.time_zone)::date + st.scheduled_time) AT TIME ZONE c.time_zone AS scheduled_for,
        (((now() AT TIME ZONE c.time_zone)::date + st.scheduled_time) AT TIME ZONE c.time_zone) > now() + interval '5 minutes' AS is_future
      FROM medications m JOIN medication_schedule_times st ON st.medication_id = m.id
      JOIN patients p ON p.id = m.patient_id JOIN clinics c ON c.id = p.clinic_id
      WHERE m.id = $1 AND st.id = $2 AND p.id = $3 AND p.clinic_id = $4 AND m.active = true`,
    [medicationId, scheduleTimeId, req.params.id, req.clinic.id]);
    if (!medication.rowCount) return res.status(404).json({ error: 'Medication not found.' });
    if (medication.rows[0].is_future) {
      return res.status(400).json({ error: 'This dose has not reached its scheduled time yet.' });
    }
    await client.query('BEGIN');
    const event = await client.query(`INSERT INTO dose_events (patient_id, medication_id, scheduled_for, status, confirmed_at)
      VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'taken' THEN now() ELSE NULL END)
      ON CONFLICT (medication_id, scheduled_for) DO UPDATE SET status = EXCLUDED.status, confirmed_at = EXCLUDED.confirmed_at
      RETURNING id`, [req.params.id, medicationId, medication.rows[0].scheduled_for, status]);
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
