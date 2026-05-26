ALTER TABLE `clientes` ADD `ultima_sync_faturamento` timestamp;--> statement-breakpoint
ALTER TABLE `clientes` ADD `ultima_sync_contratos` timestamp;--> statement-breakpoint
ALTER TABLE `totvs_faturamento` ADD `source` varchar(10) DEFAULT 'ficha' NOT NULL;