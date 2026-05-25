import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  console.log('=== Current org for TFDUML ===');
  const [current] = await conn.execute(`SELECT * FROM organizacoes WHERE codigo_t = 'TFDUML'`);
  console.table(current);
  
  console.log('\n=== Organization with tenant_id 14736 ===');
  const [target] = await conn.execute(`SELECT DISTINCT organizacao_id, organizacao, tenant_id FROM organizacoes WHERE tenant_id = 14736 LIMIT 5`);
  console.table(target);
  
  await conn.end();
}

main().catch(e => { console.error(e); process.exit(1); });
