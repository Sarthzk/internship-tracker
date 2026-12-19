CREATE TABLE `waitlist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`college` text NOT NULL,
	`grad_year` integer NOT NULL,
	`categories` text NOT NULL,
	`cities` text NOT NULL,
	`telegram` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_telegram_unique` ON `waitlist` (`telegram`);