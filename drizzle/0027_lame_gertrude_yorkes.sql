ALTER TABLE `totvs_faturamento` DROP INDEX `uq_fat_natural_key`;--> statement-breakpoint
ALTER TABLE `totvs_faturamento` DROP INDEX `uq_fat_natural_key`;--> statement-breakpoint
UPDATE `totvs_faturamento` SET `proposta` = '' WHERE `proposta` IS NULL;--> statement-breakpoint
ALTER TABLE `totvs_faturamento` MODIFY COLUMN `proposta` varchar(50) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `totvs_faturamento` ADD CONSTRAINT `uq_fat_natural_key` UNIQUE(`cliente_fatu`,`compet`,`contrato`,`proposta`,`produto`,`nf_eletr`,`parcela`);
