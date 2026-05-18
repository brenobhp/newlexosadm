ALTER TABLE `organizacoes` DROP PRIMARY KEY;--> statement-breakpoint
ALTER TABLE `organizacoes` ADD PRIMARY KEY(`id`);--> statement-breakpoint
ALTER TABLE `organizacoes` ADD `id` serial AUTO_INCREMENT NOT NULL;--> statement-breakpoint
ALTER TABLE `organizacoes` ADD CONSTRAINT `uq_org_codigo` UNIQUE(`organizacao_id`,`codigo_t`);--> statement-breakpoint
CREATE INDEX `idx_org_codigo_t` ON `organizacoes` (`codigo_t`);