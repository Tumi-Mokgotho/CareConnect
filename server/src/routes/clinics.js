const express = require('express');
const { createHash, randomBytes } = require('node:crypto');
const pool = require('../db/pool');
const { requireAuth, requireClinicRole } = require('../middleware/auth');

const router = express.Router();

router.get('/invitation', async (req, res, next) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (token.length < 32 || token.length > 200) return res.status(400).json({ error: 'Invitation link is invalid.' });
  const tokenHash = createHash('sha256').update(token).digest('hex');
  try {
    const result = await pool.query(`SELECT i.email, i.role, i.expires_at AS "expiresAt", c.name AS "clinicName"
      FROM clinic_invitations i JOIN clinics c ON c.id = i.clinic_id
      WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`, [tokenHash]);
    if (!result.rowCount) return res.status(404).json({ error: 'This invitation has expired or was already used.' });
    res.json({ invitation: result.rows[0] });
  } catch (error) { next(error); }
});

router.use(requireAuth);

router.get('/settings', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT time_zone AS "timeZone",
        missed_dose_grace_minutes AS "missedDoseGraceMinutes"
      FROM clinics WHERE id = $1`, [req.clinic.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Clinic not found.' });
    res.json({ settings: result.rows[0] });
  } catch (error) { next(error); }
});

router.patch('/settings', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  const timeZone = typeof req.body?.timeZone === 'string' ? req.body.timeZone.trim() : '';
  const graceMinutes = Number(req.body?.missedDoseGraceMinutes);
  if (!timeZone || timeZone.length > 100 || !Number.isInteger(graceMinutes) || graceMinutes < 5 || graceMinutes > 180) {
    return res.status(400).json({ error: 'Enter a valid time zone and a grace period from 5 to 180 minutes.' });
  }

  try {
    const zone = await pool.query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [timeZone]);
    if (!zone.rowCount) return res.status(400).json({ error: 'Enter a recognized IANA time zone, such as Africa/Johannesburg.' });
    const result = await pool.query(`UPDATE clinics SET time_zone = $1, missed_dose_grace_minutes = $2
      WHERE id = $3
      RETURNING time_zone AS "timeZone", missed_dose_grace_minutes AS "missedDoseGraceMinutes"`,
    [timeZone, graceMinutes, req.clinic.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Clinic not found.' });
    res.json({ settings: result.rows[0] });
  } catch (error) { next(error); }
});

router.get('/members', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT u.id, u.name, u.email, cm.role, cm.joined_at AS "joinedAt"
      FROM clinic_memberships cm JOIN users u ON u.id = cm.user_id
      WHERE cm.clinic_id = $1 AND cm.status = 'active' ORDER BY
        CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.name`, [req.clinic.id]);
    res.json({ members: result.rows });
  } catch (error) { next(error); }
});

router.get('/invitations', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT id, email, role, expires_at AS "expiresAt", created_at AS "createdAt"
      FROM clinic_invitations WHERE clinic_id = $1 AND accepted_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC`, [req.clinic.id]);
    res.json({ invitations: result.rows });
  } catch (error) { next(error); }
});

router.post('/invitations', requireClinicRole('owner', 'admin'), async (req, res, next) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const role = typeof req.body?.role === 'string' ? req.body.role : 'staff';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !['admin', 'staff'].includes(role)) {
    return res.status(400).json({ error: 'Enter a valid email and clinic role.' });
  }
  if (req.membership.role === 'admin' && role !== 'staff') {
    return res.status(403).json({ error: 'Clinic admins can invite staff members only.' });
  }
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  try {
    const [existing, member] = await Promise.all([
      pool.query(`SELECT 1 FROM clinic_invitations WHERE clinic_id = $1 AND lower(email) = $2
        AND accepted_at IS NULL AND expires_at > now() LIMIT 1`, [req.clinic.id, email]),
      pool.query(`SELECT 1 FROM clinic_memberships cm JOIN users u ON u.id = cm.user_id
        WHERE cm.clinic_id = $1 AND lower(u.email) = $2 AND cm.status = 'active'`, [req.clinic.id, email])
    ]);
    if (member.rowCount) return res.status(409).json({ error: 'That email already belongs to this clinic.' });
    if (existing.rowCount) return res.status(409).json({ error: 'A valid invitation for that email already exists.' });

    const result = await pool.query(`INSERT INTO clinic_invitations
      (clinic_id, email, role, token_hash, invited_by_user_id, expires_at)
      VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')
      RETURNING id, email, role, expires_at AS "expiresAt"`,
    [req.clinic.id, email, role, tokenHash, req.user.id]);
    const baseUrl = (process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.status(201).json({ invitation: result.rows[0], inviteUrl: `${baseUrl}/index.html?invite=${token}` });
  } catch (error) { next(error); }
});

router.post('/invitations/accept', requireAuth, async (req, res, next) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  if (token.length < 32 || token.length > 200) return res.status(400).json({ error: 'Invitation link is invalid.' });
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invitation = await client.query(`SELECT id, clinic_id, role FROM clinic_invitations
      WHERE token_hash = $1 AND lower(email) = $2 AND accepted_at IS NULL AND expires_at > now()
      FOR UPDATE`, [tokenHash, req.user.email.toLowerCase()]);
    if (!invitation.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This invitation is invalid, expired, or addressed to another email.' });
    }
    await client.query(`INSERT INTO clinic_memberships (clinic_id, user_id, role)
      VALUES ($1, $2, $3) ON CONFLICT (clinic_id, user_id) DO NOTHING`,
    [invitation.rows[0].clinic_id, req.user.id, invitation.rows[0].role]);
    await client.query('UPDATE clinic_invitations SET accepted_at = now(), accepted_by_user_id = $1 WHERE id = $2',
      [req.user.id, invitation.rows[0].id]);
    await client.query('COMMIT');
    req.session.activeClinicId = invitation.rows[0].clinic_id;
    res.json({ clinicId: invitation.rows[0].clinic_id, message: 'You joined the clinic.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
});

module.exports = router;
