ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "supabaseId" TEXT;

UPDATE "User"
SET "supabaseId" = "id"
WHERE "supabaseId" IS NULL;

ALTER TABLE "User"
ALTER COLUMN "supabaseId" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "User_supabaseId_key" ON "User"("supabaseId");
