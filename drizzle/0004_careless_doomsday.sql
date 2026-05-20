CREATE TABLE `gmv_hub` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`tenant_id` int NOT NULL,
	`mes` varchar(3) NOT NULL,
	`ano` int NOT NULL,
	`valor` decimal(14,2) DEFAULT '0',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `gmv_hub_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_gmv_tenant_mes` UNIQUE(`tenant_id`,`mes`,`ano`)
);
--> statement-breakpoint
CREATE TABLE `pedidos_hub` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`tenant_id` int NOT NULL,
	`mes` varchar(3) NOT NULL,
	`ano` int NOT NULL,
	`quantidade` int DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `pedidos_hub_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pedidos_tenant_mes` UNIQUE(`tenant_id`,`mes`,`ano`)
);
--> statement-breakpoint
CREATE INDEX `idx_gmv_tenant` ON `gmv_hub` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `idx_pedidos_tenant` ON `pedidos_hub` (`tenant_id`);