-- CreateTable
CREATE TABLE "Communication" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Communication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Communication_enrollmentId_createdAt_idx" ON "Communication"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX "Communication_status_idx" ON "Communication"("status");

-- AddForeignKey
ALTER TABLE "Communication" ADD CONSTRAINT "Communication_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
