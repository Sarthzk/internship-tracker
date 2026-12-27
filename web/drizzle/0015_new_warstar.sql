CREATE TABLE `watch` (
	`user_id` text NOT NULL,
	`company_slug` text NOT NULL,
	`company` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `watch_unique` ON `watch` (`user_id`,`company_slug`);