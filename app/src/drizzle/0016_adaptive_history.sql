ALTER TABLE `weighted_set` ADD `planned_set_id` text;--> statement-breakpoint
ALTER TABLE `workout_exercise` ADD `adaptive_baseline` text;--> statement-breakpoint
ALTER TABLE `workout_exercise` ADD `adaptive_assignment` text;--> statement-breakpoint
ALTER TABLE `workout_exercise` ADD `adaptive_history_time_ms` integer;--> statement-breakpoint
CREATE INDEX `workout_exercise_adaptive` ON `workout_exercise` (`adaptive_baseline`,`adaptive_history_time_ms`) WHERE "workout_exercise"."adaptive_baseline" is not null;