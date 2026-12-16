const express = require('express');
const bcrypt = require('bcryptjs');
const { createHash } = require('node:crypto');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const clinicName = typeof body.clinicName === 'string' ? body.clinicName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const inviteToken = typeof body.invitationToken === 'string' ? body.invitationToken : '';

  if (name.length < 1 || name.length > 120 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter your name and a valid email address.' });
  }
  if (inviteToken && (inviteToken.length < 32 || inviteToken.length > 200)) {
    return res.status(400).json({ error: 'Clinic invitation link is invalid.' });
  }
  if (!inviteToken && (clinicName.length < 1 || clinicName.length > 160)) {
    return res.status(400).json({ error: 'Enter the name of your clinic.' });
  }
  if (password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'Use a password between 12 and 128 characters.' });
  }

  const client = await pool.connect();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await client.query('BEGIN');
    const result = await client.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
      [name, email, passwordHash]
    );
    let clinic;
    if (inviteToken) {
      const tokenHash = createHash('sha256').update(inviteToken).digest('hex');
      const invitation = await client.query(`SELECT id, clinic_id, role FROM clinic_invitations
        WHERE token_hash = $1 AND lower(email) = $2 AND accepted_at IS NULL AND expires_at > now()
        FOR UPDATE`, [tokenHash, email]);
      if (!invitation.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'This clinic invitation is invalid, expired, or addressed to another email.' });
      }
      clinic = invitation.rows[0].clinic_id;
      await client.query('INSERT INTO clinic_memberships (clinic_id, user_id, role) VALUES ($1, $2, $3)',
        [clinic, result.rows[0].id, invitation.rows[0].role]);
      await client.query('UPDATE clinic_invitations SET accepted_at = now(), accepted_by_user_id = $1 WHERE id = $2',
        [result.rows[0].id, invitation.rows[0].id]);
    } else {
      const clinicResult = await client.query(
        'INSERT INTO clinics (name, created_by_user_id) VALUES ($1, $2) RETURNING id, name, created_at',
        [clinicName, result.rows[0].id]
      );
      clinic = clinicResult.rows[0].id;
      await client.query('INSERT INTO clinic_memberships (clinic_id, user_id, role) VALUES ($1, $2, \'owner\')',
        [clinic, result.rows[0].id]);
    }
    await client.query('COMMIT');
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.userId = result.rows[0].id;
    req.session.activeClinicId = clinic;
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ error: 'An account with that email already exists.' });
    next(error);
  } finally { client.release(); }
});

router.post('/login', async (req, res, next) => {
  const body = req.body || {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  try {
    const result = await pool.query(
      'SELECT id, name, email, password_hash FROM users WHERE email = $1',
      [email]
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.userId = user.id;
    res.json({ user: { id: user.id, name: user.name, email: user.email } });
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireAuth, (req, res) => res.json({
  user: req.user,
  clinics: req.memberships,
  activeClinicId: req.clinic.id,
  activeRole: req.membership.role
}));

router.post('/active-clinic', requireAuth, (req, res) => {
  const clinic = req.memberships.find(item => String(item.id) === String(req.body?.clinicId));
  if (!clinic) return res.status(403).json({ error: 'You are not a member of that clinic.' });
  req.session.activeClinicId = clinic.id;
  res.json({ clinicId: clinic.id, role: clinic.role });
});

router.post('/logout', (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('careconnect.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.status(204).end();
  });
});

module.exports = router;
