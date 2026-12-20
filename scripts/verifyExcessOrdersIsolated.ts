import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { getDb } from "../server/db";
import {
  loadExcessOrdersReport,
  loadExcessReportMonths,
} from "../server/excessOrdersReport";
import {
  createOrderConsumptionSettingsRepository,
  getCurrentConsumptionSettings,
  saveConsumptionSettings,
} from "../server/orderConsumptionSettings";

async function main() {
  assert.equal(
    process.env.MANUS_WEBDEV_TEST_ACTIVE,
    "1",
    "Executar somente pelo manus-webdev-test."
  );
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(
    ["127.0.0.1", "localhost"].includes(url.hostname),
    "Banco efêmero loopback obrigatório."
  );
  const connection = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const statements = [
      "CREATE TABLE organizacoes(id BIGINT AUTO_INCREMENT PRIMARY KEY,organizacao_id VARCHAR(36) NOT NULL,organizacao TEXT,tenant_id INT,codigo_t VARCHAR(50),canal VARCHAR(20) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
      "CREATE TABLE clientes(codigo_t VARCHAR(50) PRIMARY KEY,nome TEXT,nome_fantasia TEXT)",
      "CREATE TABLE planos(codigo_produto VARCHAR(100) PRIMARY KEY,agrupador TEXT,plano TEXT,produto TEXT,descricao_produto TEXT)",
      "CREATE TABLE contratos(id BIGINT PRIMARY KEY,codigo_t VARCHAR(50),codigo_produto VARCHAR(100),valor_unitario DECIMAL(14,2),data_assinatura_item DATE,status_contrato VARCHAR(50),descricao_produto TEXT)",
      "CREATE TABLE vendas_diarias(id BIGINT AUTO_INCREMENT PRIMARY KEY,tenant_id INT,dia DATE,categoria_raiz VARCHAR(255),is_fulfillment TINYINT,pedidos INT)",
      "CREATE TABLE competencias_publicacao(id BIGINT AUTO_INCREMENT PRIMARY KEY,ano INT,mes INT,liberado BOOLEAN,UNIQUE KEY(ano,mes))",
      "CREATE TABLE test_tenants(tenant_id VARCHAR(50) PRIMARY KEY)",
      "CREATE TABLE organization_order_package_history(id INT AUTO_INCREMENT PRIMARY KEY,organizacao_id VARCHAR(36) COLLATE utf8mb4_unicode_ci,orders INT,previous_orders INT,full_orders INT,previous_full_orders INT,actor_user_id INT,actor_name TEXT,actor_email VARCHAR(320),source ENUM('manual','import'),created_at BIGINT) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ];
    for (const statement of statements) await connection.query(statement);
    await connection.query(
      await readFile(
        new URL(
          "../drizzle/0040_organization_consumption_settings.sql",
          import.meta.url
        ),
        "utf8"
      )
    );
    await connection.query(
      "INSERT INTO organizacoes(organizacao_id,organizacao,tenant_id,codigo_t,canal) VALUES ('ORG1','Org Teste',1,'T1','INBOUND'),('ORG1','Org Teste',1,'T2','INBOUND'),('ORG2','Org AR',2,'T3','AR'),('ORG3','Org sem dados',NULL,'T4','INBOUND')"
    );
    await connection.query(
      "INSERT INTO clientes(codigo_t,nome) VALUES ('T1','Cliente Um'),('T2','Cliente Dois')"
    );
    await connection.query(
      "INSERT INTO planos(codigo_produto,agrupador,plano,produto) VALUES ('P1','Pedido Coleta',NULL,'HUB'),('P2','Pedido Full',NULL,'HUB'),('P3','Plano','Plus','HUB')"
    );
    await connection.query(
      "INSERT INTO contratos(id,codigo_t,codigo_produto,valor_unitario,data_assinatura_item,status_contrato) VALUES (1,'T1','P1',0.30,'2026-01-01','ATIVO'),(2,'T2','P1',0.30,'2026-01-01','ATIVO'),(3,'T1','P2',0.20,'2026-01-01','ATIVO'),(4,'T1','P3',500.00,'2026-01-01','ATIVO')"
    );
    await connection.query(
      "INSERT INTO organization_order_package_history(organizacao_id,orders,full_orders,actor_user_id,actor_name,source,created_at) VALUES ('ORG1',900,100,1,'Teste','manual',1),('ORG1',1000,100,1,'Teste','manual',2)"
    );
    await connection.query(
      "INSERT INTO competencias_publicacao(ano,mes,liberado) VALUES (2026,10,1),(2026,11,1),(2026,12,0)"
    );
    await connection.query(
      "INSERT INTO vendas_diarias(tenant_id,dia,categoria_raiz,is_fulfillment,pedidos) VALUES (1,'2026-10-01','A',0,0),(1,'2026-10-20','A',0,99999),(1,'2026-10-21','A',0,300),(1,'2026-10-21','B',0,300),(1,'2026-11-20','A',0,600),(1,'2026-11-05','A',1,140),(1,'2026-11-21','A',0,99999),(1,'2026-11-30','A',0,0),(2,'2026-11-01','A',0,50),(2,'2026-11-30','A',1,10),(1,'2026-12-01','A',0,99999)"
    );
    console.log("Migração 0040 e fixtures criadas somente no banco efêmero.");
    const calendar = await loadExcessReportMonths();
    assert.deepEqual(calendar.availableMonths, ["2026-11", "2026-10"]);
    let result = await loadExcessOrdersReport(
      "2026-11",
      "coleta-first",
      calendar
    );
    let first = result.rows.find(row => row.organizationId === "org1")!;
    assert.equal(first.collectionOrders, 1200);
    assert.equal(first.fullOrders, 140);
    assert.equal(first.collectionPackage, 1000);
    assert.equal(first.collectionPriceCents, 30);
    assert.equal(first.totalAmountCents, 6800);
    assert.deepEqual(first.codes, ["T1", "T2"]);
    assert.equal(
      result.rows.find(row => row.organizationId === "org2")!.collectionOrders,
      50
    );
    assert.equal(
      result.rows.find(row => row.organizationId === "org3")!.collectionOrders,
      null
    );
    await assert.rejects(loadExcessOrdersReport("2026-12", "coleta-first"));
    // Real CAS/default behavior, independently of report calculations.
    const db = drizzle(connection);
    const repo = createOrderConsumptionSettingsRepository(db);
    const settings = await getCurrentConsumptionSettings(repo, " ORG1 ");
    assert.deepEqual(settings.cycle, { startDay: 21, endDay: 20 });
    const saved = await db.transaction(tx =>
      saveConsumptionSettings(
        createOrderConsumptionSettingsRepository(tx),
        {
          organizacaoId: "org1",
          cycle: { startDay: 1, endDay: 31 },
          expectedRevision: null,
        },
        9
      )
    );
    assert.ok(saved.expectedRevision);
    result = await loadExcessOrdersReport("2026-11", "coleta-first");
    first = result.rows.find(row => row.organizationId === "org1")!;
    assert.equal(first.periodStart, "2026-11-01");
    assert.equal(first.collectionOrders, 100599);
    await assert.rejects(
      db.transaction(tx =>
        saveConsumptionSettings(
          createOrderConsumptionSettingsRepository(tx),
          {
            organizacaoId: "org1",
            cycle: { startDay: 5, endDay: 4 },
            expectedRevision: null,
          },
          9
        )
      ),
      (error: any) => error.code === "CONFLICT"
    );
    await db.transaction(tx =>
      saveConsumptionSettings(
        createOrderConsumptionSettingsRepository(tx),
        {
          organizacaoId: "org1",
          cycle: null,
          expectedRevision: saved.expectedRevision,
        },
        9
      )
    );
    await connection.query(
      "INSERT INTO contratos(id,codigo_t,codigo_produto,valor_unitario,data_assinatura_item,status_contrato) VALUES (5,'T2','P1',0.40,'2026-01-01','ATIVO')"
    );
    first = (await loadExcessOrdersReport("2026-11", "coleta-first")).rows.find(
      row => row.organizationId === "org1"
    )!;
    assert.equal(first.collectionPriceCents, null);
    assert.equal(first.totalAmountCents, null);
    await connection.query(
      "INSERT INTO organizacoes(organizacao_id,organizacao,tenant_id,codigo_t,canal) VALUES ('ORG-OTHER','Org Outra',1,'T5','AR')"
    );
    first = (await loadExcessOrdersReport("2026-11", "coleta-first")).rows.find(
      row => row.organizationId === "org1"
    )!;
    assert.equal(first.collectionOrders, null);
    assert.equal(first.totalAmountCents, null);
    console.log(
      "PASS: SQL real, ciclos, soma da base importada, sem duplicação por CódigoT/contrato, pacote atual, tarifas conflitantes, liberação, tenant ambíguo e configuração CAS/reset."
    );
  } finally {
    await connection.end();
    const db = await getDb();
    await (db as any)?.$client?.end();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
