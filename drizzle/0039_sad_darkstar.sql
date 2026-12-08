ALTER TABLE `organization_order_package_history` MODIFY COLUMN `orders` int;--> statement-breakpoint
ALTER TABLE `organization_order_package_history` ADD `full_orders` int;--> statement-breakpoint
ALTER TABLE `organization_order_package_history` ADD `previous_full_orders` int;