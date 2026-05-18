CREATE TABLE `agrupadores` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`nome` varchar(200) NOT NULL,
	`protegido` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `agrupadores_id` PRIMARY KEY(`id`),
	CONSTRAINT `agrupadores_nome_unique` UNIQUE(`nome`)
);
--> statement-breakpoint
CREATE TABLE `clientes` (
	`codigo_t` varchar(50) NOT NULL,
	`nome` text,
	`nome_fantasia` text,
	`unidade` text,
	`cnpj` varchar(20),
	`ativo` varchar(10),
	`mrr_real` decimal(14,2),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clientes_codigo_t` PRIMARY KEY(`codigo_t`)
);
--> statement-breakpoint
CREATE TABLE `contratos` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`numero_contrato` varchar(100),
	`codigo_agrupador` text,
	`agrupador` text,
	`data_assinatura_item` date,
	`centro_custo` text,
	`codigo_produto` varchar(100),
	`descricao_produto` text,
	`descricao_grupo_produto` text,
	`numero_proposta` text,
	`quantidade_item` decimal(14,4),
	`valor_unitario` decimal(14,2),
	`valor_total_bruto` decimal(14,2),
	`valor_total_contrato` decimal(14,2),
	`status_contrato` varchar(50),
	`data_situacao` date,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contratos_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_contrato` UNIQUE(`numero_contrato`,`codigo_produto`,`codigo_t`)
);
--> statement-breakpoint
CREATE TABLE `organizacoes` (
	`organizacao_id` varchar(36) NOT NULL,
	`organizacao` text,
	`tenant_id` int,
	`codigo_t` varchar(50),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `organizacoes_organizacao_id` PRIMARY KEY(`organizacao_id`)
);
--> statement-breakpoint
CREATE TABLE `planos` (
	`codigo_produto` varchar(100) NOT NULL,
	`descricao_produto` text,
	`tipo_contrato` text,
	`agrupador` text,
	`produto` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `planos_codigo_produto` PRIMARY KEY(`codigo_produto`)
);
--> statement-breakpoint
CREATE TABLE `receita_contabil` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`cliente_nome` text,
	`mes` varchar(3) NOT NULL,
	`ano` int NOT NULL,
	`valor` decimal(14,2),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `receita_contabil_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_receita` UNIQUE(`codigo_t`,`mes`,`ano`)
);
--> statement-breakpoint
CREATE INDEX `idx_contrato_cliente` ON `contratos` (`codigo_t`);--> statement-breakpoint
CREATE INDEX `idx_contrato_status` ON `contratos` (`status_contrato`);--> statement-breakpoint
CREATE INDEX `idx_receita_cliente` ON `receita_contabil` (`codigo_t`);