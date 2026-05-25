import 'dotenv/config';
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.execute(`
  SELECT id, cliente_fatu, compet, contrato, produto, nf_eletr, parcela, val_liqd, job_id
  FROM totvs_faturamento 
  WHERE cliente_fatu = 'TFDPXV' AND compet = '05/2026'
  ORDER BY id DESC
  LIMIT 10
`);
for (const r of rows) {
  console.log(JSON.stringify(r));
}

// Count total duplicates in the table
const [dupeCount] = await conn.execute(`
  SELECT COUNT(*) as total_dupes FROM (
    SELECT cliente_fatu, compet, contrato, produto, nf_eletr, parcela, COUNT(*) as cnt
    FROM totvs_faturamento
    GROUP BY cliente_fatu, compet, contrato, produto, nf_eletr, parcela
    HAVING cnt > 1
  ) t
`);
console.log('\nTotal duplicate groups:', JSON.stringify(dupeCount[0]));

await conn.end();
