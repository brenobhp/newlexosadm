import 'dotenv/config';
import mysql from 'mysql2/promise';
const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.execute(`
  SELECT ph.tenant_id, ph.mes, ph.ano, ph.quantidade
  FROM pedidos_hub ph
  WHERE ph.quantidade > 0
  AND ph.tenant_id NOT IN (SELECT DISTINCT tenant_id FROM organizacoes WHERE tenant_id IS NOT NULL)
  ORDER BY ph.ano DESC, ph.tenant_id
  LIMIT 20
`);
console.log('Orphan pedidos (tenant_id not in organizacoes):', rows.length);
if (rows.length > 0) console.log(JSON.stringify(rows.slice(0, 5), null, 2));
await conn.end();
