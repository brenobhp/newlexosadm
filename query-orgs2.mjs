import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  const orgIds = fs.readFileSync('/home/ubuntu/upload/pasted_content_2.txt', 'utf-8')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const placeholders = orgIds.map(() => '?').join(',');
  const [rows] = await conn.execute(
    `SELECT codigo_t FROM organizacoes WHERE organizacao_id IN (${placeholders}) ORDER BY codigo_t`,
    orgIds
  );

  for (const r of rows) {
    console.log(r.codigo_t);
  }

  // Check which org IDs had no match
  const foundOrgIds = new Set();
  const [allRows] = await conn.execute(
    `SELECT organizacao_id, codigo_t FROM organizacoes WHERE organizacao_id IN (${placeholders})`,
    orgIds
  );
  for (const r of allRows) {
    foundOrgIds.add(r.organizacao_id.toUpperCase());
  }
  const missing = orgIds.filter(id => !foundOrgIds.has(id.toUpperCase()));
  if (missing.length > 0) {
    console.error(`\n--- Organizações sem correspondência (${missing.length}): ---`);
    for (const m of missing) {
      console.error(m);
    }
  }

  await conn.end();
}

main().catch(e => { console.error(e); process.exit(1); });
