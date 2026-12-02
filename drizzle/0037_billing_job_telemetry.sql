CREATE TABLE `totvs_job_events` (
	`event_id` varchar(100) NOT NULL,
	`job_id` varchar(50) NOT NULL,
	`run_id` varchar(80) NOT NULL,
	`type` varchar(20) NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `totvs_job_events_event_id` PRIMARY KEY(`event_id`)
);
--> statement-breakpoint
CREATE INDEX `idx_totvs_job_events_job_type_time` ON `totvs_job_events` (`job_id`,`type`,`created_at`);