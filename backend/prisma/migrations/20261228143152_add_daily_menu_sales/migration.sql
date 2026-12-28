-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "dailyLimit" INTEGER;

-- CreateTable
CREATE TABLE "MenuItemDailySales" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "dailyLimit" INTEGER NOT NULL,
    "soldCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItemDailySales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuItemDailySales_outletId_businessDate_idx" ON "MenuItemDailySales"("outletId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItemDailySales_menuItemId_businessDate_key" ON "MenuItemDailySales"("menuItemId", "businessDate");

-- AddForeignKey
ALTER TABLE "MenuItemDailySales" ADD CONSTRAINT "MenuItemDailySales_menuItemId_outletId_fkey" FOREIGN KEY ("menuItemId", "outletId") REFERENCES "MenuItem"("id", "outletId") ON DELETE CASCADE ON UPDATE CASCADE;
