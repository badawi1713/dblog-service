CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"lessons" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "courses_lessons_check" CHECK ("courses"."lessons" between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "course_id" uuid;--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "lessons_passed" integer;--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "minutes_studied" integer;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "courses_name_unique" ON "courses" USING btree (lower("name")) WHERE "courses"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_course_id_index" ON "entries" USING btree ("course_id");--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_lessons_passed_check" CHECK ("entries"."lessons_passed" is null or ("entries"."course_id" is not null and "entries"."lessons_passed" between 1 and 1000));--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_minutes_studied_check" CHECK ("entries"."minutes_studied" is null or ("entries"."course_id" is not null and "entries"."minutes_studied" between 1 and 1440));