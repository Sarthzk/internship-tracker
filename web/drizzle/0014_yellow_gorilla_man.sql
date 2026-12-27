CREATE TABLE `ai_use` (
	`provider` text NOT NULL,
	`day` text NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`provider`, `day`)
);
--> statement-breakpoint
ALTER TABLE `resume` ADD `agreed_to` text;