BEGIN;

CREATE TABLE "RssLibrarySource" (
  "id" TEXT NOT NULL,
  "publisher" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "canonicalUrl" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RssLibrarySource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RssLibrarySource_canonicalUrl_key" ON "RssLibrarySource"("canonicalUrl");
CREATE INDEX "RssLibrarySource_publisher_idx" ON "RssLibrarySource"("publisher");
CREATE INDEX "RssLibrarySource_createdBy_idx" ON "RssLibrarySource"("createdBy");

ALTER TABLE "RssLibrarySource"
  ADD CONSTRAINT "RssLibrarySource_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
