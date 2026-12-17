CREATE TABLE `organization_consumption_settings` (
	`organizacao_id` varchar(36) NOT NULL,
	`start_day` int NOT NULL,
	`end_day` int NOT NULL,
	`revision` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `organization_consumption_settings_organizacao_id` PRIMARY KEY(`organizacao_id`)
);
