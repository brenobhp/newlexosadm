import 'dotenv/config';
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.execute(`
  SELECT id, cliente_fatu, compet, contrato, produto, nf_eletr, parcela, val_liqd, job_id, created_at, updated_at
  FROM totvs_faturamento 
  WHERE cliente_fatu = 'TFDPXV' AND compet = '05/2026'
  ORDER BY id DESC
  LIMIT 10
`);
console.table(rows);

// Check if the unique index actually exists
const [indexes] = await conn.execute(`SHOW INDEX FROM totvs_faturamento WHERE Key_name = 'uq_fat_natural_key'`);
console.log('\nUnique index info:');
console.table(indexes);

await conn.end();
