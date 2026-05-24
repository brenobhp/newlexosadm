import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  const [rows] = await conn.execute(`
    SELECT tf.produto AS codigo_produto, tf.descpro AS descricao, COUNT(*) AS qtd_registros
    FROM totvs_faturamento tf
    WHERE (LOWER(tf.descpro) LIKE '%lexos%' OR LOWER(tf.descpro) LIKE '%mktp%')
      AND tf.produto NOT IN (SELECT p.codigo_produto FROM planos p)
      AND tf.produto != ''
    GROUP BY tf.produto, tf.descpro
    ORDER BY tf.descpro
  `);
  
  if (rows.length === 0) {
    console.log('Nenhum produto com "lexos" ou "mktp" na descrição está faltando na tabela de tipo contrato.');
  } else {
    console.log(`Encontrados ${rows.length} produtos com "lexos"/"mktp" NÃO cadastrados na tabela tipo contrato:\n`);
    console.log('Código Produto\tDescrição\tQtd Registros');
    console.log('---');
    for (const row of rows) {
      console.log(`${row.codigo_produto}\t${row.descricao}\t${row.qtd_registros}`);
    }
  }
  
  // Also check: products in faturamento with lexos/mktp that ARE in planos (for reference)
  const [existing] = await conn.execute(`
    SELECT DISTINCT tf.produto AS codigo_produto, tf.descpro AS descricao
    FROM totvs_faturamento tf
    WHERE (LOWER(tf.descpro) LIKE '%lexos%' OR LOWER(tf.descpro) LIKE '%mktp%')
      AND tf.produto IN (SELECT p.codigo_produto FROM planos p)
    ORDER BY tf.descpro
  `);
  console.log(`\n--- Para referência: ${existing.length} produtos lexos/mktp JÁ cadastrados na tabela tipo contrato ---`);
  
  await conn.end();
}

main().catch(e => { console.error(e); process.exit(1); });
