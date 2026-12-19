CREATE TABLE `ingest_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`listing_count` integer NOT NULL,
	`new_count` integer NOT NULL,
	`changed_count` integer NOT NULL,
	`removed_count` integer NOT NULL,
	`new_ids` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `listings` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`company_slug` text NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`cities` text NOT NULL,
	`is_remote` integer NOT NULL,
	`url` text NOT NULL,
	`first_seen` text NOT NULL,
	`date_posted` text,
	`batches` text NOT NULL,
	`term` text NOT NULL,
	`start_year` integer,
	`duration_months` integer,
	`status` text NOT NULL,
	`closed_at` text,
	`hidden` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `listings_status_first_seen` ON `listings` (`status`,`first_seen`);--> statement-breakpoint
CREATE INDEX `listings_category` ON `listings` (`category`);--> statement-breakpoint
CREATE INDEX `listings_company` ON `listings` (`company_slug`);--> statement-breakpoint
CREATE TABLE `tracker_health` (
	`company_slug` text PRIMARY KEY NOT NULL,
	`last_success` text,
	`consecutive_failures` integer NOT NULL,
	`last_error` text,
	`last_count` integer,
	`zero_since` text,
	`failure_alerted` integer NOT NULL,
	`updated_at` text NOT NULL
);
