require('dotenv').config({ path: require('node:path').resolve(__dirname, '../../.env') });

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || process.env.SESSION_SECRET.startsWith('replace-')) {
  throw new Error('SESSION_SECRET must be set to a random value with at least 32 characters.');
}

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const pool = require('./db/pool');
const { startDoseScheduler } = require('./services/dose-scheduler');

const app = express();
const PgSession = connectPgSimple(session);
const isProduction = process.env.NODE_ENV === 'production';
const projectRoot = path.resolve(__dirname, '../..');

if (isProduction) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '50kb' }));
app.use(session({
  name: 'careconnect.sid',
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProduction, maxAge: 8 * 60 * 60 * 1000 }
}));
app.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || !req.get('origin')) return next();
  try {
    if (new URL(req.get('origin')).host !== req.get('host')) {
      return res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    }
    next();
  } catch {
    res.status(403).json({ error: 'Invalid request origin.' });
  }
});

app.get('/api/health', async (req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) { next(error); }
});
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/clinics', require('./routes/clinics'));
app.use('/api/patients', require('./routes/patients'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/alerts', require('./routes/alerts'));
app.use('/api/sms-logs', require('./routes/sms-logs'));

const publicFiles = new Set(['index.html', 'dashboard.html', 'patients.html', 'add-patient.html', 'profile.html', 'alerts.html', 'sms-log.html', 'team.html', 'style.css', 'script.js']);
app.get(['/', ...[...publicFiles].map(file => `/${file}`)], (req, res, next) => {
  const file = req.path === '/' ? 'index.html' : req.path.slice(1);
  if (!publicFiles.has(file)) return next();
  res.sendFile(path.join(projectRoot, file), { maxAge: isProduction ? '1h' : 0 }, error => error && next(error));
});
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((error, req, res, next) => {
  console.error('Request failed:', error.message);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'The server could not complete that request.' });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`CareConnect is listening on port ${port}.`));
const stopDoseScheduler = startDoseScheduler();

async function shutdown() {
  stopDoseScheduler();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
