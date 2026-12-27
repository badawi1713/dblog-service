-- Hanya kalau ikonnya masih bawaan, supaya pilihan pemilik di admin tidak tertimpa.
UPDATE "categories" SET "icon" = 'pokeball', "updated_at" = now() WHERE "slug" = 'pokemon' AND "icon" = 'paw';
