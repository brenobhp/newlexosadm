CREATE TABLE `competencias_publicacao` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`ano` int NOT NULL,
	`mes` int NOT NULL,
	`liberado` boolean NOT NULL DEFAULT false,
	`atualizado_por` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `competencias_publicacao_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_competencia_publicacao` UNIQUE(`ano`,`mes`)
);
--> statement-breakpoint
CREATE INDEX `idx_competencia_publicacao_status` ON `competencias_publicacao` (`liberado`,`ano`,`mes`);
--> statement-breakpoint
INSERT INTO `competencias_publicacao` (`ano`, `mes`, `liberado`) VALUES
	(2026, 1, true),
	(2026, 2, true),
	(2026, 3, true),
	(2026, 4, true),
	(2026, 5, true),
	(2026, 6, true),
	(2026, 7, true),
	(2026, 8, false);
--> statement-breakpoint
INSERT IGNORE INTO `competencias_publicacao` (`ano`, `mes`, `liberado`)
SELECT CAST(SUBSTRING(periodo, 1, 4) AS UNSIGNED), CAST(SUBSTRING(periodo, 6, 2) AS UNSIGNED), true
FROM (
	SELECT DISTINCT DATE_FORMAT(dia, '%Y-%m') AS periodo FROM vendas_diarias
	UNION SELECT DISTINCT CONCAT(SUBSTRING(compet, 4, 4), '-', SUBSTRING(compet, 1, 2)) FROM totvs_faturamento WHERE compet REGEXP '^[0-9]{2}/[0-9]{4}$'
	UNION SELECT DISTINCT CONCAT(ano, '-', LPAD(FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0')) FROM receita_contabil
) historico
WHERE periodo < '2026-08';
