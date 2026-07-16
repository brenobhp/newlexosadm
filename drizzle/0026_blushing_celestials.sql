ALTER TABLE `users` MODIFY COLUMN `role` enum('user','admin','viewer') NOT NULL DEFAULT 'user';--> statement-breakpoint
ALTER TABLE `clientes` ADD `unidade_venda_code` varchar(50);--> statement-breakpoint
ALTER TABLE `contatos` ADD CONSTRAINT `uq_contato_email_codigot` UNIQUE(`email`,`codigo_t`);