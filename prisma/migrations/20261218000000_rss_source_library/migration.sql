BEGIN;

ALTER TABLE "Source" ADD COLUMN "libraryId" TEXT;
ALTER TABLE "Source" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

CREATE UNIQUE INDEX "Source_userId_libraryId_key" ON "Source"("userId", "libraryId");

COMMIT;
