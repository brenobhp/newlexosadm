CREATE TABLE `contatos` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`nome` text,
	`email` varchar(320),
	`telefone` varchar(50),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contatos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_contatos_codigo_t` ON `contatos` (`codigo_t`);