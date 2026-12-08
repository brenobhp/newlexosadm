CREATE TABLE `organization_order_package_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organizacao_id` varchar(36) NOT NULL,
	`orders` int NOT NULL,
	`previous_orders` int,
	`actor_user_id` int NOT NULL,
	`actor_name` text NOT NULL,
	`actor_email` varchar(320),
	`source` enum('manual','import') NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `organization_order_package_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `role` enum('user','admin','viewer','contract_admin') NOT NULL DEFAULT 'user';--> statement-breakpoint
CREATE INDEX `idx_order_package_org_revision` ON `organization_order_package_history` (`organizacao_id`,`id`);