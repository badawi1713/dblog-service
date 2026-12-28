ALTER TABLE "profile" ADD COLUMN "passport_badge" text DEFAULT 'Warga db-log' NOT NULL;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "passport_shows" text DEFAULT 'umur' NOT NULL;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_passport_shows_check" CHECK ("profile"."passport_shows" in ('umur', 'bulan', 'zodiak'));