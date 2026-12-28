-- AlterTable
ALTER TABLE "Staff" ADD COLUMN "stationId" TEXT;

-- CreateIndex
CREATE INDEX "Staff_stationId_outletId_companyId_idx"
ON "Staff"("stationId", "outletId", "companyId");

-- AddForeignKey
ALTER TABLE "Staff"
ADD CONSTRAINT "Staff_stationId_outletId_companyId_fkey"
FOREIGN KEY ("stationId", "outletId", "companyId")
REFERENCES "Station"("id", "outletId", "companyId")
ON DELETE RESTRICT
ON UPDATE CASCADE;
