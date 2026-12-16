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
      WHERE p.owner_user_id = $1 ORDER BY a.created_at DESC LIMIT 200`, [req.user.id]);
    res.json({ alerts: result.rows });
  } catch (error) { next(error); }
});

module.exports = router;
