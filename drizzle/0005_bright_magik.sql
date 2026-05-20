CREATE TABLE `totvs_clientes` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`customer_code` varchar(50) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `totvs_clientes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_totvs_cliente_user` UNIQUE(`user_id`,`customer_code`)
);
--> statement-breakpoint
CREATE TABLE `totvs_sessions` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`cookies_json` text NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `totvs_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_totvs_cliente_user` ON `totvs_clientes` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_totvs_session_user` ON `totvs_sessions` (`user_id`);