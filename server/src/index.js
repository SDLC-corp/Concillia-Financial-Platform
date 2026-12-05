import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { one } from './db.js';
import { authenticate } from './auth.js';
import authRoutes from './routes/auth.js';
import metaRoutes from './routes/meta.js';
import periodRoutes from './routes/periods.js';
import closeRoutes from './routes/close.js';
import reconRoutes from './routes/recons.js';
import matchingRoutes from './routes/matching.js';
import journalRoutes from './routes/journals.js';
import auditRoutes from './routes/audit.js';
import dashboardRoutes from './routes/dashboard.js';
import collabRoutes from './routes/collab.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);

if (one('SELECT COUNT(*) AS c FROM users').c === 0) {
  const { seedDatabase } = await import('./seedData.js');
  seedDatabase();
  console.log('Database was empty: loaded demo data.');
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api', authenticate);
app.use('/api/meta', metaRoutes);
app.use('/api/periods', periodRoutes);
app.use('/api/close', closeRoutes);
app.use('/api/recons', reconRoutes);
app.use('/api/matching', matchingRoutes);
app.use('/api/journals', journalRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api', collabRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built client in production.
const dist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message, details: err.details });
});

app.listen(PORT, () => console.log(`Concillia API listening on http://localhost:${PORT}`));
