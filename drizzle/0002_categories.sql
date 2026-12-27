CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"color" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"show_in_gallery" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid
);
--> statement-breakpoint
-- Lima kategori lama menjadi isi awal tabel, lalu setiap catatan disambungkan ke barisnya.
INSERT INTO "categories" ("slug", "name", "icon", "color", "position", "show_in_gallery") VALUES
	('gym', 'Gym', 'barbell', 'coral', 1, false),
	('pokemon', 'Pokemon', 'paw', 'yellow', 2, false),
	('gambar', 'Gambar', 'brush', 'lilac', 3, true),
	('kode', 'Kode', 'code', 'teal', 4, false),
	('harian', 'Harian', 'leaf', 'green', 5, false);--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "category_id" uuid;--> statement-breakpoint
UPDATE "entries" SET "category_id" = "categories"."id" FROM "categories" WHERE "categories"."slug" = "entries"."category"::text;--> statement-breakpoint
ALTER TABLE "entries" ALTER COLUMN "category_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_slug_unique" ON "categories" USING btree ("slug") WHERE "categories"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_unique" ON "categories" USING btree (lower("name")) WHERE "categories"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_category_id_index" ON "entries" USING btree ("category_id");