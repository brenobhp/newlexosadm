CREATE TABLE `excecoes_competencia` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`mes` varchar(3) NOT NULL,
	`ano` int NOT NULL,
	`descricao` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `excecoes_competencia_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_excecao_mes_ano` UNIQUE(`mes`,`ano`)
);
