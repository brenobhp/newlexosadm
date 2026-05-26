CREATE TABLE `impostos` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`nome` varchar(100) NOT NULL,
	`aliquota` decimal(5,2) NOT NULL,
	`ativo` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `impostos_id` PRIMARY KEY(`id`),
	CONSTRAINT `impostos_nome_unique` UNIQUE(`nome`)
);
