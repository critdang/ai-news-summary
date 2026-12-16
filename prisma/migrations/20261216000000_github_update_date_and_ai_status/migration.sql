ALTER TABLE "Article"
ADD COLUMN "githubUpdatedAt" TIMESTAMP(3);

UPDATE "Article"
SET "processingStatus" = 'pending'
WHERE "processingStatus" = 'failed'
  AND "aiSummary" IS NULL;
