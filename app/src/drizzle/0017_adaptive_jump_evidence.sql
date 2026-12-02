ALTER TABLE `workout_exercise` ADD `adaptive_jump_load` text;--> statement-breakpoint
ALTER TABLE `workout_exercise` ADD `adaptive_complete_load` text;--> statement-breakpoint
CREATE INDEX `workout_exercise_jump` ON `workout_exercise` (`adaptive_baseline`,`adaptive_history_time_ms`) WHERE "workout_exercise"."adaptive_jump_load" is not null;--> statement-breakpoint
CREATE INDEX `workout_exercise_complete_load` ON `workout_exercise` (`adaptive_baseline`,`adaptive_complete_load`,`adaptive_history_time_ms`) WHERE "workout_exercise"."adaptive_complete_load" is not null;