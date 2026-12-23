-- Capture version 8 leaves no stored capture readable, so the table is recreated empty rather
-- than copied: action_id and summary are NOT NULL with nothing to fill them, and payload moves last.
DROP TABLE `probe_captures`;--> statement-breakpoint
CREATE TABLE `probe_captures` (
	`id` text NOT NULL,
	`branch_id` text NOT NULL,
	`target_entry_id` text NOT NULL,
	`action_id` text NOT NULL,
	`captured_at` integer NOT NULL,
	`capture_mode` text NOT NULL,
	`embedding_model_id` text,
	`failure_reason` text,
	`summary` text NOT NULL,
	`payload` blob,
	PRIMARY KEY(`branch_id`, `id`),
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action
);