CREATE TABLE `free_kit_use` (
	`identity` text PRIMARY KEY NOT NULL,
	`used` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `user` ADD `free_kits_before` integer DEFAULT 0 NOT NULL;