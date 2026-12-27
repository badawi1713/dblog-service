ALTER TABLE "board_notes" ADD COLUMN "image_id" uuid;--> statement-breakpoint
ALTER TABLE "board_notes" ADD CONSTRAINT "board_notes_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_notes_image_index" ON "board_notes" USING btree ("image_id");