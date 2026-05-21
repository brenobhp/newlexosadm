import { createConnection } from 'mysql2/promise';

const url = new URL(process.env.DATABASE_URL);
const conn = await createConnection({
  host: url.hostname,
  port: parseInt(url.port),
  user: url.username,
  password: decodeURIComponent(url.password),
  database: url.pathname.slice(1),
  ssl: { rejectUnauthorized: false }
});

console.log('=== TOTVS JOBS (últimos 5) ===');
const [jobs] = await conn.query('SELECT * FROM totvs_jobs ORDER BY started_at DESC LIMIT 5');
console.table(jobs.map(j => ({
  id: j.id,
  status: j.status,
  total_clients: j.total_clients,
  processed: j.processed_clients,
  success: j.success_count,
  errors: j.error_count,
  records: j.total_records,
  started: j.started_at,
  completed: j.completed_at
})));

console.log('\n=== TOTVS FATURAMENTO (últimos 10 registros) ===');
const [faturamento] = await conn.query('SELECT id, job_id, cliente_fatu, nome_clien, contrato, produto, descpro, val_total, compet, emissao, vencto, val_liqd, date_from, date_to FROM totvs_faturamento ORDER BY created_at DESC LIMIT 10');
console.table(faturamento);

console.log('\n=== CONTAGEM POR JOB ===');
const [counts] = await conn.query('SELECT job_id, COUNT(*) as registros, COUNT(DISTINCT cliente_fatu) as clientes FROM totvs_faturamento GROUP BY job_id ORDER BY job_id DESC');
console.table(counts);

console.log('\n=== AMOSTRA COMPLETA (1 registro) ===');
const [sample] = await conn.query('SELECT * FROM totvs_faturamento ORDER BY created_at DESC LIMIT 1');
console.log(JSON.stringify(sample[0], null, 2));

await conn.end();
