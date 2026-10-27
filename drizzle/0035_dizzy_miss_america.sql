CREATE TABLE `totvs_job_clients` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` varchar(50) NOT NULL,
	`codigo_t` varchar(50) NOT NULL,
	`position` int NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'pending',
	`error` text,
	`record_count` int NOT NULL DEFAULT 0,
	`attempts` int NOT NULL DEFAULT 0,
	`updated_at` bigint,
	CONSTRAINT `totvs_job_clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_totvs_job_client` UNIQUE(`job_id`,`codigo_t`)
);
--> statement-breakpoint
ALTER TABLE `totvs_jobs` ADD `resumable` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `totvs_jobs` ADD `use_fallback` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `totvs_jobs` ADD `run_id` varchar(80);--> statement-breakpoint
ALTER TABLE `totvs_jobs` ADD `paused_reason` varchar(500);--> statement-breakpoint
ALTER TABLE `totvs_jobs` ADD `last_heartbeat_at` bigint;--> statement-breakpoint
CREATE INDEX `idx_totvs_job_client_status` ON `totvs_job_clients` (`job_id`,`status`);