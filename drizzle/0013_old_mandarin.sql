ALTER TABLE `contratos` DROP INDEX `uq_contrato`;--> statement-breakpoint
ALTER TABLE `contratos` ADD `item` varchar(100);--> statement-breakpoint
ALTER TABLE `contratos` ADD CONSTRAINT `uq_contrato_v2` UNIQUE(`codigo_t`,`codigo_produto`,`numero_contrato`,`item`,`data_assinatura_item`);