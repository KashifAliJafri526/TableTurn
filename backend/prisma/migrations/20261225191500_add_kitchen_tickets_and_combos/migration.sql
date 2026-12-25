-- CreateEnum
CREATE TYPE "KitchenTicketStatus" AS ENUM ('PENDING', 'READY');

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "category" TEXT,
ADD COLUMN     "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "isCombo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shortName" TEXT,
ADD COLUMN     "stationId" TEXT;

-- CreateTable
CREATE TABLE "MenuItemComponent" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "comboMenuItemId" TEXT NOT NULL,
    "componentMenuItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "MenuItemComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenTicket" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "status" "KitchenTicketStatus" NOT NULL DEFAULT 'PENDING',
    "readyAt" TIMESTAMP(3),
    "readyUndoUsed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KitchenTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenTicketItem" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "shortName" TEXT,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "KitchenTicketItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuItemComponent_outletId_idx" ON "MenuItemComponent"("outletId");

-- CreateIndex
CREATE INDEX "MenuItemComponent_componentMenuItemId_outletId_idx" ON "MenuItemComponent"("componentMenuItemId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItemComponent_comboMenuItemId_componentMenuItemId_key" ON "MenuItemComponent"("comboMenuItemId", "componentMenuItemId");

-- CreateIndex
CREATE INDEX "KitchenTicket_companyId_outletId_stationId_status_createdAt_idx" ON "KitchenTicket"("companyId", "outletId", "stationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "KitchenTicket_orderId_outletId_idx" ON "KitchenTicket"("orderId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenTicket_orderId_stationId_key" ON "KitchenTicket"("orderId", "stationId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenTicket_id_outletId_key" ON "KitchenTicket"("id", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenTicket_id_orderId_outletId_key" ON "KitchenTicket"("id", "orderId", "outletId");

-- CreateIndex
CREATE INDEX "KitchenTicketItem_ticketId_orderId_outletId_idx" ON "KitchenTicketItem"("ticketId", "orderId", "outletId");

-- CreateIndex
CREATE INDEX "KitchenTicketItem_orderItemId_orderId_outletId_idx" ON "KitchenTicketItem"("orderItemId", "orderId", "outletId");

-- CreateIndex
CREATE INDEX "KitchenTicketItem_menuItemId_outletId_idx" ON "KitchenTicketItem"("menuItemId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Station_id_outletId_key" ON "Station"("id", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Station_id_outletId_companyId_key" ON "Station"("id", "outletId", "companyId");

-- CreateIndex
CREATE INDEX "MenuItem_stationId_outletId_idx" ON "MenuItem"("stationId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_id_outletId_companyId_key" ON "Order"("id", "outletId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_id_outletId_key" ON "OrderItem"("id", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_id_orderId_outletId_key" ON "OrderItem"("id", "orderId", "outletId");

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_stationId_outletId_companyId_fkey" FOREIGN KEY ("stationId", "outletId", "companyId") REFERENCES "Station"("id", "outletId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItemComponent" ADD CONSTRAINT "MenuItemComponent_comboMenuItemId_outletId_fkey" FOREIGN KEY ("comboMenuItemId", "outletId") REFERENCES "MenuItem"("id", "outletId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItemComponent" ADD CONSTRAINT "MenuItemComponent_componentMenuItemId_outletId_fkey" FOREIGN KEY ("componentMenuItemId", "outletId") REFERENCES "MenuItem"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_orderId_outletId_companyId_fkey" FOREIGN KEY ("orderId", "outletId", "companyId") REFERENCES "Order"("id", "outletId", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_stationId_outletId_companyId_fkey" FOREIGN KEY ("stationId", "outletId", "companyId") REFERENCES "Station"("id", "outletId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicketItem" ADD CONSTRAINT "KitchenTicketItem_ticketId_orderId_outletId_fkey" FOREIGN KEY ("ticketId", "orderId", "outletId") REFERENCES "KitchenTicket"("id", "orderId", "outletId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicketItem" ADD CONSTRAINT "KitchenTicketItem_orderItemId_orderId_outletId_fkey" FOREIGN KEY ("orderItemId", "orderId", "outletId") REFERENCES "OrderItem"("id", "orderId", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenTicketItem" ADD CONSTRAINT "KitchenTicketItem_menuItemId_outletId_fkey" FOREIGN KEY ("menuItemId", "outletId") REFERENCES "MenuItem"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;
