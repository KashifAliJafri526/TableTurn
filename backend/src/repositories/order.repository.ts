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

      // Reject empty orders, duplicate items and invalid quantities.
      if (
        menuItemIds.length === 0 ||
        new Set(menuItemIds).size !== menuItemIds.length ||
        input.items.some(
          (item) =>
            !Number.isSafeInteger(item.quantity) ||
            item.quantity <= 0
        )
      ) {
        return null;
      }

      // Fetch requested items and their combo components.
      // Every lookup remains restricted to the authenticated tenant/outlet.
      const menuItems = await tx.menuItem.findMany({
        where: {
          id: { in: menuItemIds },
          companyId: input.companyId,
          outletId: input.outletId,
          isAvailable: true,
          isActive: true,
        },
        include: {
          station: true,
          comboComponents: {
            include: {
              componentMenuItem: {
                include: {
                  station: true,
                },
              },
            },
          },
        },
      });

      if (menuItems.length !== menuItemIds.length) {
        return null;
      }

      const menuItemMap = new Map(
        menuItems.map((item) => [item.id, item])
      );

      // Validate all kitchen routing before creating the order.
      for (const requestedItem of input.items) {
        const menuItem = menuItemMap.get(
          requestedItem.menuItemId
        );

        if (!menuItem) {
          return null;
        }

        if (menuItem.isCombo) {
          // A combo is priced as one menu item and has no
          // independent kitchen station.
          if (
            menuItem.stationId !== null ||
            menuItem.comboComponents.length === 0
          ) {
            return null;
          }

          for (const component of menuItem.comboComponents) {
            const child = component.componentMenuItem;

            if (
              !Number.isSafeInteger(component.quantity) ||
              component.quantity <= 0 ||
              !child.isActive ||
              !child.isAvailable ||
              child.isCombo ||
              !child.stationId ||
              !child.station
            ) {
              return null;
            }

            const kitchenQuantity =
              requestedItem.quantity * component.quantity;

            if (!Number.isSafeInteger(kitchenQuantity)) {
              return null;
            }
          }
        } else {
          // A regular menu item must have exactly one assigned station.
          if (
            !menuItem.stationId ||
            !menuItem.station ||
            menuItem.comboComponents.length > 0
          ) {
            return null;
          }
        }
      }

      // Calculate order totals using database prices only.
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

        const unitPrice = new Prisma.Decimal(
          menuItem.price.toString()
        );

        const subtotal = unitPrice.mul(
          requestedItem.quantity
        );

        total = total.plus(subtotal);

        return {
          menuItemId: menuItem.id,
          quantity: requestedItem.quantity,
          unitPrice,
          subtotal,
        };
      });

      // Create the order and original priced order items.
      const createdOrder = await tx.order.create({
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
          items: true,
        },
      });

      // Map original order lines so component tickets can reference
      // the combo's original priced OrderItem.
      const orderItemMap = new Map(
        createdOrder.items.map((item) => [
          item.menuItemId,
          item,
        ])
      );

      type KitchenItemInput = {
        orderItemId: string;
        menuItemId: string;
        itemName: string;
        shortName: string | null;
        quantity: number;
      };

      // Group all kitchen items by their assigned station.
      const stationItems = new Map<
        string,
        KitchenItemInput[]
      >();

      const addKitchenItem = (
        stationId: string,
        kitchenItem: KitchenItemInput
      ) => {
        const existing = stationItems.get(stationId) ?? [];

        existing.push(kitchenItem);

        stationItems.set(stationId, existing);
      };

      for (const requestedItem of input.items) {
        const menuItem = menuItemMap.get(
          requestedItem.menuItemId
        );

        const orderItem = orderItemMap.get(
          requestedItem.menuItemId
        );

        if (!menuItem || !orderItem) {
          throw new Error(
            "Created order item unexpectedly missing"
          );
        }

        if (menuItem.isCombo) {
          // Expand combo components. Their quantities affect
          // kitchen preparation, not the order price.
          for (const component of menuItem.comboComponents) {
            const child = component.componentMenuItem;
            const stationId = child.stationId;

            if (!stationId || !child.station) {
              throw new Error(
                "Validated combo component lost its station"
              );
            }

            addKitchenItem(stationId, {
              orderItemId: orderItem.id,
              menuItemId: child.id,
              itemName: child.name,
              shortName: child.shortName,
              quantity:
                requestedItem.quantity * component.quantity,
            });
          }
        } else {
          const stationId = menuItem.stationId;

          if (!stationId) {
            throw new Error(
              "Validated menu item lost its station"
            );
          }

          addKitchenItem(stationId, {
            orderItemId: orderItem.id,
            menuItemId: menuItem.id,
            itemName: menuItem.name,
            shortName: menuItem.shortName,
            quantity: requestedItem.quantity,
          });
        }
      }

      // Create one kitchen ticket per station, inside the same
      // transaction as the order.
      for (const [stationId, items] of stationItems) {
        await tx.kitchenTicket.create({
          data: {
            companyId: input.companyId,
            outletId: input.outletId,
            orderId: createdOrder.id,
            stationId,
            items: {
              create: items,
            },
          },
        });
      }

      // Return the order with its generated kitchen tickets.
      return tx.order.findUniqueOrThrow({
        where: {
          id: createdOrder.id,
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
          kitchenTickets: {
            include: {
              station: {
                select: {
                  id: true,
                  name: true,
                },
              },
              items: true,
            },
          },
        },
      });
    });
  }
}

export const orderRepository = new OrderRepository();
