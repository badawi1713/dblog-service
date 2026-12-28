CREATE TABLE "pokemon" (
	"number" smallint PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"types" text[] NOT NULL,
	"stats" smallint[] NOT NULL,
	"genders" text[] NOT NULL,
	"sprite" text NOT NULL,
	"sprite_female" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pokemon_stats_check" CHECK (cardinality("pokemon"."stats") = 6),
	CONSTRAINT "pokemon_number_check" CHECK ("pokemon"."number" between 1 and 1025)
);
--> statement-breakpoint
ALTER TABLE "board_notes" ADD COLUMN "pokemon" smallint;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "gender" text;--> statement-breakpoint
ALTER TABLE "board_notes" ADD CONSTRAINT "board_notes_pokemon_pokemon_number_fk" FOREIGN KEY ("pokemon") REFERENCES "public"."pokemon"("number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_gender_check" CHECK ("team_members"."gender" in ('male', 'female', 'none'));