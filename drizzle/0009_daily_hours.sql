CREATE TABLE "daily_hours" (
	"date" date PRIMARY KEY NOT NULL,
	"coding" smallint[] NOT NULL,
	"screen" smallint[],
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_hours_length_check" CHECK (cardinality("daily_hours"."coding") = 24 and cardinality("daily_hours"."screen") = 24)
);
