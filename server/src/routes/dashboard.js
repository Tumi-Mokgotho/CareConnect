const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const [stats, schedule, activity] = await Promise.all([
      pool.query(`SELECT
        (SELECT COUNT(*)::int FROM patients WHERE owner_user_id = $1) AS total_patients,
        (SELECT COUNT(DISTINCT p.id)::int FROM patients p JOIN medications m ON m.patient_id = p.id AND m.active
          WHERE p.owner_user_id = $1) AS active_schedules,
        (SELECT COUNT(*)::int FROM dose_events d JOIN patients p ON p.id = d.patient_id
          WHERE p.owner_user_id = $1 AND d.scheduled_for::date = CURRENT_DATE AND d.status = 'taken') AS confirmed_today,
        (SELECT COUNT(*)::int FROM dose_events d JOIN patients p ON p.id = d.patient_id
          WHERE p.owner_user_id = $1 AND d.scheduled_for::date = CURRENT_DATE AND d.status = 'missed') AS missed_today`, [req.user.id]),
      pool.query(`SELECT p.id AS patient_id, p.full_name AS patient_name, m.name AS medication_name,
          m.dosage, to_char(m.scheduled_time, 'HH24:MI') AS scheduled_time
        FROM patients p JOIN medications m ON m.patient_id = p.id AND m.active
        WHERE p.owner_user_id = $1 ORDER BY m.scheduled_time LIMIT 100`, [req.user.id]),
      pool.query(`SELECT d.status, d.scheduled_for, p.full_name AS patient_name, m.name AS medication_name
        FROM dose_events d JOIN patients p ON p.id = d.patient_id JOIN medications m ON m.id = d.medication_id
        WHERE p.owner_user_id = $1 ORDER BY d.scheduled_for DESC LIMIT 8`, [req.user.id])
    ]);
    res.json({ stats: stats.rows[0], schedule: schedule.rows, activity: activity.rows });
  } catch (error) { next(error); }
});

module.exports = router;
