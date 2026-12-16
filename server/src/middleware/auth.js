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
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { requireAuth };
