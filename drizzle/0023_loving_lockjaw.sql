CREATE TABLE `import_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`type` varchar(50) NOT NULL,
	`status` enum('pending','processing','completed','failed') NOT NULL DEFAULT 'pending',
	`total_rows` int NOT NULL DEFAULT 0,
	`processed_rows` int NOT NULL DEFAULT 0,
	`error_count` int NOT NULL DEFAULT 0,
	`errors` text,
	`started_at` timestamp,
	`completed_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`created_by` int,
	CONSTRAINT `import_jobs_id` PRIMARY KEY(`id`)
);
