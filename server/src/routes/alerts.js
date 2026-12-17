const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT a.id, a.message, a.status, a.created_at AS "createdAt",
        p.id AS "patientId", p.full_name AS "patientName"
      FROM alerts a JOIN patients p ON p.id = a.patient_id
      WHERE p.clinic_id = $1 ORDER BY a.created_at DESC LIMIT 200`, [req.clinic.id]);
    res.json({ alerts: result.rows });
  } catch (error) { next(error); }
});

router.patch('/:id/resolve', async (req, res, next) => {
  if (!/^\d+$/.test(String(req.params.id))) {
    return res.status(400).json({ error: 'Invalid alert ID.' });
  }

  try {
    const result = await pool.query(`UPDATE alerts a
      SET status = 'resolved', resolved_at = now()
      FROM patients p
      WHERE a.patient_id = p.id AND a.id = $1 AND p.clinic_id = $2 AND a.status = 'open'
      RETURNING a.id, a.status, a.resolved_at AS "resolvedAt"`, [req.params.id, req.clinic.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Open alert not found.' });
    res.json({ alert: result.rows[0] });
  } catch (error) { next(error); }
});

module.exports = router;
