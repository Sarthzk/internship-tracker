CREATE TABLE `pass` (
	`user_id` text PRIMARY KEY NOT NULL,
	`ends_at` integer NOT NULL,
	`source` text NOT NULL,
	`founder` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `kit` ADD `on_pass` integer DEFAULT false NOT NULL;