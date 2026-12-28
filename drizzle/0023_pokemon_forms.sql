ALTER TABLE "pokemon" DROP CONSTRAINT "pokemon_number_check";--> statement-breakpoint
ALTER TABLE "pokemon" ADD CONSTRAINT "pokemon_number_check" CHECK ("pokemon"."number" between 1 and 32000);