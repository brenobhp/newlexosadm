CREATE TABLE `tenant_usage_history` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`tenant_id` int NOT NULL,
	`mes` int NOT NULL,
	`ano` int NOT NULL,
	`anuncios` int DEFAULT 0,
	`produtos` int DEFAULT 0,
	`ultima_atividade` timestamp,
	`imported_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `tenant_usage_history_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_usage_tenant_mes` UNIQUE(`tenant_id`,`mes`,`ano`)
);
--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `source` varchar(20) NOT NULL DEFAULT 'ficha';--> statement-breakpoint
CREATE INDEX `idx_usage_tenant` ON `tenant_usage_history` (`tenant_id`);