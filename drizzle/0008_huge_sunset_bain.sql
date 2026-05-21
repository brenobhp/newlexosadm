CREATE TABLE `erp_integracoes` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`tenant_id` int NOT NULL,
	`nome` varchar(200) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `erp_integracoes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_erp_tenant_nome` UNIQUE(`tenant_id`,`nome`)
);
--> statement-breakpoint
CREATE INDEX `idx_erp_tenant` ON `erp_integracoes` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `idx_erp_nome` ON `erp_integracoes` (`nome`);