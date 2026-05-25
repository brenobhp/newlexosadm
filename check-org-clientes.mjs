import 'dotenv/config';
import mysql from 'mysql2/promise';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
// Check GIGA MAX (tenant 15470)
const [rows] = await conn.execute(`
  SELECT o.organizacao_id, o.organizacao, o.tenant_id, o.codigo_t
  FROM organizacoes o
  WHERE o.tenant_id = 15470
`);
console.log('Org records for tenant 15470:', rows.length);
console.log(JSON.stringify(rows, null, 2));

// Check if those codigo_t exist in clientes table
if (rows.length > 0) {
  const codes = rows.map(r => r.codigo_t);
  const [clients] = await conn.execute(`SELECT codigo_t, nome FROM clientes WHERE codigo_t IN (${codes.map(() => '?').join(',')})`, codes);
  console.log('\nClientes found:', clients.length);
  console.log(JSON.stringify(clients, null, 2));
}
await conn.end();
