CREATE TABLE `integration_api_keys` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(80) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`token_hint` varchar(32) NOT NULL,
	`scopes_json` text NOT NULL,
	`created_by` int NOT NULL,
	`created_at` bigint NOT NULL,
	`last_used_at` bigint,
	`revoked_at` bigint,
	`revoked_by` int,
	CONSTRAINT `integration_api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_integration_key_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `integration_import_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`key_id` int NOT NULL,
	`job_type` varchar(20) NOT NULL,
	`job_id` varchar(100) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `integration_import_jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_integration_import_job` UNIQUE(`job_type`,`job_id`)
);
--> statement-breakpoint
CREATE INDEX `idx_integration_key_creator` ON `integration_api_keys` (`created_by`);--> statement-breakpoint
CREATE INDEX `idx_integration_job_key` ON `integration_import_jobs` (`key_id`);