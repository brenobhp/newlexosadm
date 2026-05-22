import { createConnection } from 'mysql2/promise';
import { readFileSync } from 'fs';

// Read DATABASE_URL from .env
const envContent = readFileSync('.env', 'utf8');
const match = envContent.match(/DATABASE_URL=["']?([^"'\n]+)/);
const url = match?.[1];

const conn = await createConnection(url);

const [rows] = await conn.execute(
  `SELECT cliente_fatu, COUNT(*) as registros 
   FROM totvs_faturamento 
   GROUP BY cliente_fatu 
   ORDER BY cliente_fatu`
);

console.log(`Total de clientes com ficha de faturamento: ${rows.length}\n`);
console.log("Código     | Registros");
console.log("-----------|----------");
rows.forEach(r => {
  console.log(`${r.cliente_fatu.padEnd(10)} | ${r.registros}`);
});

const [total] = await conn.execute(`SELECT COUNT(*) as total FROM totvs_faturamento`);
console.log(`\nTotal geral de registros: ${total[0].total}`);

await conn.end();
process.exit(0);
