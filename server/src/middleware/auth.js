const pool = require('../db/pool');

async function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }

  try {
    const result = await pool.query(
      'SELECT id, name, email FROM users WHERE id = $1',
      [req.session.userId]
    );
    if (!result.rowCount) {
      return req.session.destroy(() => res.status(401).json({ error: 'Please sign in again.' }));
    }
    req.user = result.rows[0];
    const memberships = await pool.query(`SELECT c.id, c.name, cm.role
      FROM clinic_memberships cm JOIN clinics c ON c.id = cm.clinic_id
      WHERE cm.user_id = $1 AND cm.status = 'active' ORDER BY c.name, c.id`, [req.user.id]);
    req.memberships = memberships.rows;
    const active = memberships.rows.find(item => String(item.id) === String(req.session.activeClinicId)) || memberships.rows[0];
    if (!active) return res.status(403).json({ error: 'Your account is not a member of an active clinic.' });
    req.clinic = active;
    req.membership = active;
    req.session.activeClinicId = active.id;
    next();
  } catch (error) {
    next(error);
  }
}

function requireClinicRole(...roles) {
  return (req, res, next) => {
    if (!req.membership || !roles.includes(req.membership.role)) {
      return res.status(403).json({ error: 'Your clinic role does not allow this action.' });
    }
    next();
  };
}

module.exports = { requireAuth, requireClinicRole };
