CREATE TABLE `contatos_internos` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`email` varchar(320) NOT NULL,
	`nome` text,
	`telefone` varchar(50),
	`tipo` varchar(50),
	`cargo` text,
	`unidade_venda_code` varchar(50),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contatos_internos_id` PRIMARY KEY(`id`),
	CONSTRAINT `contatos_internos_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `contatos_internos_clientes` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`contato_interno_id` int NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `contatos_internos_clientes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ci_cliente` UNIQUE(`contato_interno_id`,`codigo_t`)
);
--> statement-breakpoint
CREATE TABLE `unidades_venda` (
	`code` varchar(50) NOT NULL,
	`name` varchar(200) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `unidades_venda_code` PRIMARY KEY(`code`)
);
--> statement-breakpoint
CREATE INDEX `idx_ci_tipo` ON `contatos_internos` (`tipo`);--> statement-breakpoint
CREATE INDEX `idx_ci_unidade` ON `contatos_internos` (`unidade_venda_code`);--> statement-breakpoint
CREATE INDEX `idx_cic_codigo_t` ON `contatos_internos_clientes` (`codigo_t`);--> statement-breakpoint
CREATE INDEX `idx_cic_contato` ON `contatos_internos_clientes` (`contato_interno_id`);