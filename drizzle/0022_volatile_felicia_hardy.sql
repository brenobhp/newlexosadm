ALTER TABLE `gmv_hub` DROP INDEX `uq_gmv_tenant_mes`;--> statement-breakpoint
ALTER TABLE `pedidos_hub` DROP INDEX `uq_pedidos_tenant_mes`;--> statement-breakpoint
ALTER TABLE `gmv_hub` ADD `plataforma` varchar(100) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `gmv_hub` ADD `is_fulfillment` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `gmv_hub` ADD `plataforma_label` varchar(150) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `pedidos_hub` ADD `plataforma` varchar(100) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `pedidos_hub` ADD `is_fulfillment` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `pedidos_hub` ADD `plataforma_label` varchar(150) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `gmv_hub` ADD CONSTRAINT `uq_gmv_tenant_mes_plat` UNIQUE(`tenant_id`,`mes`,`ano`,`plataforma`,`is_fulfillment`);--> statement-breakpoint
ALTER TABLE `pedidos_hub` ADD CONSTRAINT `uq_pedidos_tenant_mes_plat` UNIQUE(`tenant_id`,`mes`,`ano`,`plataforma`,`is_fulfillment`);