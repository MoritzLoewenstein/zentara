CREATE TABLE "queue_jobs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "key" TEXT,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "attempts_max" INTEGER NOT NULL DEFAULT 5,
    "available_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "queue_jobs_available_at_idx" ON "queue_jobs"("available_at");
CREATE UNIQUE INDEX "queue_jobs_type_key_key" ON "queue_jobs"("type", "key");
