// Resets the database and loads demo data. Stop the API server first (Windows locks the database file).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const dbFile = path.join(dataDir, process.env.DB_NAME || 'concillia.db');

for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
  try {
    fs.rmSync(f, { force: true });
  } catch (e) {
    console.error(`Could not delete ${f}. Is the server still running? (${e.code})`);
    process.exit(1);
  }
}
fs.rmSync(path.join(dataDir, 'uploads'), { recursive: true, force: true });

const { seedDatabase } = await import('./seedData.js');
seedDatabase();
console.log('Demo data loaded. Sign in with any demo account; password: demo1234');
