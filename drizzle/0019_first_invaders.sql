CREATE TABLE `test_tenants` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`tenant_id` varchar(100) NOT NULL,
	`nota` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `test_tenants_id` PRIMARY KEY(`id`),
	CONSTRAINT `test_tenants_tenant_id_unique` UNIQUE(`tenant_id`)
);
