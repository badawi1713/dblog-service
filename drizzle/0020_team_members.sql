CREATE TABLE "team_members" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"position" smallint NOT NULL,
	"number" smallint NOT NULL,
	"name" text NOT NULL,
	"types" text[] NOT NULL,
	"stats" smallint[] NOT NULL,
	"sprite" text NOT NULL,
	"nickname" text DEFAULT '' NOT NULL,
	"level" smallint,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "team_members_position_check" CHECK (abs("team_members"."position") between 1 and 6),
	CONSTRAINT "team_members_level_check" CHECK ("team_members"."level" between 1 and 100),
	CONSTRAINT "team_members_stats_check" CHECK (cardinality("team_members"."stats") = 6)
);
--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_members_position_unique" ON "team_members" USING btree ("position") WHERE "team_members"."deleted_at" is null;