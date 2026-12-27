CREATE TYPE "public"."event_kind" AS ENUM('libur', 'cuti', 'acara');--> statement-breakpoint
CREATE TYPE "public"."note_status" AS ENUM('menunggu', 'tampil', 'ditolak');--> statement-breakpoint
CREATE TABLE "board_notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"color" text NOT NULL,
	"status" "note_status" DEFAULT 'menunggu' NOT NULL,
	"reply" text DEFAULT '' NOT NULL,
	"owner_hash" text,
	"ip" text,
	"network" text,
	"posted_on" date DEFAULT (now() at time zone 'Asia/Jakarta')::date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"created_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "board_notes_body_check" CHECK (char_length("board_notes"."body") between 1 and 255)
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"kind" "event_kind" NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"start_time" time,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "events_period_check" CHECK ("events"."ends_on" >= "events"."starts_on")
);
--> statement-breakpoint
ALTER TABLE "board_notes" ADD CONSTRAINT "board_notes_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_notes" ADD CONSTRAINT "board_notes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "board_notes_daily_unique" ON "board_notes" USING btree ("network","posted_on");--> statement-breakpoint
CREATE INDEX "board_notes_status_index" ON "board_notes" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "board_notes_owner_index" ON "board_notes" USING btree ("owner_hash");--> statement-breakpoint
CREATE INDEX "events_period_index" ON "events" USING btree ("starts_on","ends_on") WHERE "events"."deleted_at" is null;