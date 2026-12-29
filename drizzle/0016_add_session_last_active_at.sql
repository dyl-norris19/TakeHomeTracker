ALTER TABLE `sessions` ADD `last_active_at` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE `sessions`
SET
    `last_active_at` = `expires_at` - 2592000,
    `expires_at` = `expires_at` - 2592000 + 28800;
