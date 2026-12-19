CREATE TABLE `notification` (
	`user_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`sent_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_unique` ON `notification` (`user_id`,`listing_id`);--> statement-breakpoint
CREATE INDEX `notification_sent` ON `notification` (`user_id`,`sent_at`);--> statement-breakpoint
ALTER TABLE `profile` ADD `alerts_on` integer DEFAULT false NOT NULL;