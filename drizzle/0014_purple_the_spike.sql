CREATE TABLE `client_inconsistencies` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`type` varchar(50) NOT NULL,
	`message` text,
	`detected_at` timestamp NOT NULL DEFAULT (now()),
	`resolved_at` timestamp,
	`job_id` varchar(50),
	CONSTRAINT `client_inconsistencies_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_client_type` UNIQUE(`codigo_t`,`type`)
);
--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `contrato` varchar(50) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `produto` varchar(100) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `compet` varchar(20) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `nf_eletr` varchar(30) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `parcela` varchar(30) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` ADD CONSTRAINT `uq_fat_natural_key` UNIQUE(`cliente_fatu`,`compet`,`contrato`,`produto`,`nf_eletr`,`parcela`);--> statement-breakpoint
CREATE INDEX `idx_type` ON `client_inconsistencies` (`type`);--> statement-breakpoint
CREATE INDEX `idx_codigo_t` ON `client_inconsistencies` (`codigo_t`);