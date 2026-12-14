CREATE TABLE `study_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`version` integer NOT NULL,
	`experience` text NOT NULL,
	`example` integer NOT NULL,
	`comparison` integer NOT NULL,
	`seconds` integer NOT NULL,
	`takeaway` text NOT NULL,
	`obstacle` text NOT NULL,
	`assistance` text NOT NULL,
	`share` integer NOT NULL
);
