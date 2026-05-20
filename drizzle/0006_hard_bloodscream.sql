CREATE TABLE `totvs_faturamento` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`job_id` varchar(50) NOT NULL,
	`cliente_fatu` varchar(50) NOT NULL,
	`nome_clien` text,
	`contrato` varchar(50),
	`proposta` varchar(50),
	`cond_pagto` varchar(50),
	`produto` varchar(100),
	`descpro` text,
	`quant` varchar(30),
	`un` varchar(10),
	`val_unit` varchar(30),
	`val_total` varchar(30),
	`per_rateio` varchar(30),
	`qtd_rateio` varchar(30),
	`compet` varchar(20),
	`rps` varchar(30),
	`nf_eletr` varchar(30),
	`emissao` varchar(20),
	`vencto` varchar(20),
	`parcela` varchar(20),
	`val_liqd` varchar(30),
	`mennota` text,
	`date_from` varchar(10),
	`date_to` varchar(10),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `totvs_faturamento_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `totvs_jobs` (
	`id` varchar(50) NOT NULL,
	`user_id` int NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'running',
	`total_clients` int NOT NULL,
	`processed_clients` int NOT NULL DEFAULT 0,
	`success_count` int NOT NULL DEFAULT 0,
	`error_count` int NOT NULL DEFAULT 0,
	`total_records` int NOT NULL DEFAULT 0,
	`errors_json` text,
	`date_from` varchar(10),
	`date_to` varchar(10),
	`started_at` timestamp NOT NULL DEFAULT (now()),
	`completed_at` timestamp,
	CONSTRAINT `totvs_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_totvs_fat_user_job` ON `totvs_faturamento` (`user_id`,`job_id`);--> statement-breakpoint
CREATE INDEX `idx_totvs_fat_cliente` ON `totvs_faturamento` (`cliente_fatu`);--> statement-breakpoint
CREATE INDEX `idx_totvs_jobs_user` ON `totvs_jobs` (`user_id`);