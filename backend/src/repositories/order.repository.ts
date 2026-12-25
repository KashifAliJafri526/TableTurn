import {
  OrderSource,
  Prisma,
} from "@prisma/client";

import { prisma } from "../db/prisma";

export interface CreateOrderInput {
  companyId: string;
  outletId: string;
  staffId: string;
  source: OrderSource;
  items: {
    menuItemId: string;
    quantity: number;
  }[];
}

export class OrderRepository {
  async create(input: CreateOrderInput) {
    return prisma.$transaction(async (tx) => {
      const menuItemIds = input.items.map(
        (item) => item.menuItemId
      );

      // Reject duplicate menu items.
      if (new Set(menuItemIds).size !== menuItemIds.length) {
        return null;
      }

      // Fetch only available items belonging to this company and outlet.
      const menuItems = await tx.menuItem.findMany({
        where: {
          id: { in: menuItemIds },
          companyId: input.companyId,
          outletId: input.outletId,
          isAvailable: true,
        },
      });

      // Reject missing, unavailable, or cross-outlet items.
      if (menuItems.length !== menuItemIds.length) {
        return null;
      }

      const menuItemMap = new Map(
        menuItems.map((item) => [item.id, item])
      );

      let total = new Prisma.Decimal(0);

      const orderItems = input.items.map((requestedItem) => {
        const menuItem = menuItemMap.get(
          requestedItem.menuItemId
        );

        if (!menuItem) {
          throw new Error(
            "Validated menu item unexpectedly missing"
          );
        }

        // Always use the database price.
        const unitPrice = new Prisma.Decimal(
          menuItem.price.toString()
        );

        // Calculate item subtotal.
        const subtotal = unitPrice.mul(
          requestedItem.quantity
        );

        // Add subtotal to order total.
        total = total.plus(subtotal);

        return {
          menuItemId: menuItem.id,
          quantity: requestedItem.quantity,
          unitPrice,
          subtotal,
        };
      });

      // Create order and order items atomically.
      return tx.order.create({
        data: {
          companyId: input.companyId,
          outletId: input.outletId,
          staffId: input.staffId,
          source: input.source,
          total,
          items: {
            create: orderItems,
          },
        },
        include: {
          items: {
            include: {
              menuItem: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
      });
    });
  }
}

export const orderRepository = new OrderRepository();
