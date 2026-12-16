const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT s.id, s.recipient_phone AS recipient, s.message,
        s.status, s.created_at AS "createdAt", p.full_name AS "patientName"
      FROM sms_logs s JOIN patients p ON p.id = s.patient_id
      WHERE p.owner_user_id = $1 ORDER BY s.created_at DESC LIMIT 200`, [req.user.id]);
    res.json({ messages: result.rows });
  } catch (error) { next(error); }
});

module.exports = router;
