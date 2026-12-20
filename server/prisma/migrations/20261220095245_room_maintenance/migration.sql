-- CreateEnum
CREATE TYPE "RoomMaintenanceStatus" AS ENUM ('PLANNED', 'ONGOING', 'DONE', 'CANCELLED');

-- CreateTable
CREATE TABLE "RoomMaintenance" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RoomMaintenanceStatus" NOT NULL DEFAULT 'PLANNED',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoomMaintenance_roomId_startsAt_idx" ON "RoomMaintenance"("roomId", "startsAt");

-- CreateIndex
CREATE INDEX "RoomMaintenance_status_startsAt_idx" ON "RoomMaintenance"("status", "startsAt");

-- AddForeignKey
ALTER TABLE "RoomMaintenance" ADD CONSTRAINT "RoomMaintenance_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
