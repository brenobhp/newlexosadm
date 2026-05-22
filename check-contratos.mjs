import 'dotenv/config';
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await conn.execute(
  `SELECT id, codigo_t, codigo_produto, numero_contrato, item, data_assinatura_item, valor_total_contrato, status_contrato 
   FROM contratos 
   WHERE codigo_t = '14189' 
   ORDER BY codigo_produto, item`
);
console.log(JSON.stringify(rows, null, 2));
await conn.end();
