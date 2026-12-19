CREATE TABLE "ApiRequestHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "statusCode" INTEGER,
    "durationMs" INTEGER NOT NULL,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApiRequestHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ApiRequestHistory_userId_createdAt_idx" ON "ApiRequestHistory"("userId", "createdAt");
CREATE INDEX "ApiRequestHistory_createdAt_idx" ON "ApiRequestHistory"("createdAt");
ALTER TABLE "ApiRequestHistory" ADD CONSTRAINT "ApiRequestHistory_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
