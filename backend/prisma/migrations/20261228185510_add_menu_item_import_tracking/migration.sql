-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "availabilityTiming" TEXT;

-- CreateTable
CREATE TABLE "MenuItemImport" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "menuItemId" TEXT,
    "sourceKey" TEXT NOT NULL,
    "sourceWorkbook" TEXT NOT NULL,
    "sourceSheet" TEXT NOT NULL,
    "sourceRowNumber" INTEGER NOT NULL,
    "sourceItemCode" TEXT,
    "sourceItemName" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItemImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuItemImport_companyId_outletId_idx" ON "MenuItemImport"("companyId", "outletId");

-- CreateIndex
CREATE INDEX "MenuItemImport_sourceWorkbook_sourceSheet_sourceRowNumber_idx" ON "MenuItemImport"("sourceWorkbook", "sourceSheet", "sourceRowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItemImport_outletId_sourceKey_key" ON "MenuItemImport"("outletId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItemImport_menuItemId_outletId_key" ON "MenuItemImport"("menuItemId", "outletId");

-- AddForeignKey
ALTER TABLE "MenuItemImport" ADD CONSTRAINT "MenuItemImport_outletId_companyId_fkey" FOREIGN KEY ("outletId", "companyId") REFERENCES "Outlet"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItemImport" ADD CONSTRAINT "MenuItemImport_menuItemId_outletId_fkey" FOREIGN KEY ("menuItemId", "outletId") REFERENCES "MenuItem"("id", "outletId") ON DELETE CASCADE ON UPDATE CASCADE;
