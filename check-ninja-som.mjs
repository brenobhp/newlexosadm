import 'dotenv/config';
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection(process.env.DATABASE_URL);

// Find Ninja Som client codes
const [orgs] = await conn.execute(
  `SELECT codigo_t, organizacao, tenant_id FROM organizacoes WHERE organizacao LIKE '%NINJA%'`
);
console.log("=== Ninja Som orgs ===");
console.log(orgs);

const codes = orgs.map(o => o.codigo_t).filter(Boolean);
console.log("\nCodes:", codes);

if (codes.length > 0) {
  // Check all competencias for Ninja Som
  const [compets] = await conn.execute(
    `SELECT DISTINCT compet FROM totvs_faturamento WHERE cliente_fatu IN (${codes.map(() => '?').join(',')}) ORDER BY compet`,
    codes
  );
  console.log("\n=== All competencias ===");
  console.log(compets.map(r => r.compet));

  // Check the 2017 records specifically
  const [records2017] = await conn.execute(
    `SELECT id, cliente_fatu, nome_clien, contrato, produto, descpro, compet, nf_eletr, emissao, vencto, val_total, val_liqd, updated_at 
     FROM totvs_faturamento 
     WHERE cliente_fatu IN (${codes.map(() => '?').join(',')}) AND compet LIKE '%2017%'
     ORDER BY compet`,
    codes
  );
  console.log(`\n=== Records with 2017 competencia (${records2017.length}) ===`);
  for (const r of records2017) {
    console.log(JSON.stringify(r));
  }

  // Check recent records (emissao this month) to compare
  const [recentRecords] = await conn.execute(
    `SELECT id, cliente_fatu, nome_clien, contrato, produto, descpro, compet, nf_eletr, emissao, vencto, val_total, val_liqd, updated_at 
     FROM totvs_faturamento 
     WHERE cliente_fatu IN (${codes.map(() => '?').join(',')}) AND emissao >= '2025-05-01'
     ORDER BY emissao DESC`,
    codes
  );
  console.log(`\n=== Recent records (emissao >= 2025-05-01): ${recentRecords.length} ===`);
  for (const r of recentRecords.slice(0, 10)) {
    console.log(JSON.stringify(r));
  }
}

await conn.end();
