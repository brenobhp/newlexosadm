ALTER TABLE `organizacoes` ADD `canal` varchar(20) DEFAULT 'INBOUND' NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_org_canal` ON `organizacoes` (`canal`);