import 'dotenv/config';
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection(process.env.DATABASE_URL);

// Step 1: Drop the unique index temporarily
console.log('Step 1: Dropping unique index...');
await conn.execute(`ALTER TABLE totvs_faturamento DROP INDEX uq_fat_natural_key`);
console.log('Done.');

// Step 2: Update NULL parcela to empty string
console.log('Step 2: Updating NULL parcela to empty string...');
const [upd] = await conn.execute(`UPDATE totvs_faturamento SET parcela = '' WHERE parcela IS NULL`);
console.log(`Updated ${upd.affectedRows} rows.`);

// Step 3: Also fix NULL compet, contrato, produto, nf_eletr
console.log('Step 3: Fixing other NULL fields in unique key...');
await conn.execute(`UPDATE totvs_faturamento SET compet = '' WHERE compet IS NULL`);
await conn.execute(`UPDATE totvs_faturamento SET contrato = '' WHERE contrato IS NULL`);
await conn.execute(`UPDATE totvs_faturamento SET produto = '' WHERE produto IS NULL`);
await conn.execute(`UPDATE totvs_faturamento SET nf_eletr = '' WHERE nf_eletr IS NULL`);
console.log('Done.');

// Step 4: Remove duplicates, keeping only the latest (highest id)
console.log('Step 4: Removing duplicates (keeping highest id)...');
const [del] = await conn.execute(`
  DELETE t1 FROM totvs_faturamento t1
  INNER JOIN totvs_faturamento t2
  WHERE t1.id < t2.id
    AND t1.cliente_fatu = t2.cliente_fatu
    AND t1.compet = t2.compet
    AND t1.contrato = t2.contrato
    AND t1.produto = t2.produto
    AND t1.nf_eletr = t2.nf_eletr
    AND t1.parcela = t2.parcela
`);
console.log(`Deleted ${del.affectedRows} duplicate rows.`);

// Step 5: Recreate the unique index
console.log('Step 5: Recreating unique index...');
await conn.execute(`ALTER TABLE totvs_faturamento ADD UNIQUE INDEX uq_fat_natural_key (cliente_fatu, compet, contrato, produto, nf_eletr, parcela)`);
console.log('Done.');

// Step 6: Alter column defaults to NOT NULL with empty string default
console.log('Step 6: Altering columns to NOT NULL DEFAULT ""...');
await conn.execute(`ALTER TABLE totvs_faturamento MODIFY parcela varchar(30) NOT NULL DEFAULT ''`);
await conn.execute(`ALTER TABLE totvs_faturamento MODIFY compet varchar(20) NOT NULL DEFAULT ''`);
await conn.execute(`ALTER TABLE totvs_faturamento MODIFY contrato varchar(50) NOT NULL DEFAULT ''`);
await conn.execute(`ALTER TABLE totvs_faturamento MODIFY nf_eletr varchar(30) NOT NULL DEFAULT ''`);
console.log('Done.');

// Verify
const [verify] = await conn.execute(`
  SELECT COUNT(*) as total_dupes FROM (
    SELECT cliente_fatu, compet, contrato, produto, nf_eletr, parcela, COUNT(*) as cnt
    FROM totvs_faturamento
    GROUP BY cliente_fatu, compet, contrato, produto, nf_eletr, parcela
    HAVING cnt > 1
  ) t
`);
console.log('Remaining duplicate groups:', verify[0].total_dupes);

const [total] = await conn.execute(`SELECT COUNT(*) as total FROM totvs_faturamento`);
console.log('Total records:', total[0].total);

await conn.end();
console.log('\nAll done!');
