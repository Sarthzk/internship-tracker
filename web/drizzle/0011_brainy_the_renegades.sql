CREATE TABLE `kit` (
	`user_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`company` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`result` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kit_unique` ON `kit` (`user_id`,`listing_id`);--> statement-breakpoint
CREATE INDEX `kit_created` ON `kit` (`created_at`);--> statement-breakpoint
CREATE TABLE `resume` (
	`user_id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`consent_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
