import fs from 'node:fs';
import { DB_PATH } from './config.js';
import { closeDb, getDb } from './db.js';
import { seedIfEmpty } from './seed.js';

closeDb();
for (const suffix of ['', '-wal', '-shm']) {
  const f = `${DB_PATH}${suffix}`;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
getDb();
seedIfEmpty();
closeDb();
console.log('Database reset and re-seeded successfully.');
