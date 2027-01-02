ALTER TABLE "books" ADD COLUMN "year" integer;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "synopsis" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "cover_id" uuid;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_cover_id_media_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "books_cover_id_index" ON "books" USING btree ("cover_id");--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_year_check" CHECK ("books"."year" between 1000 and 2100);