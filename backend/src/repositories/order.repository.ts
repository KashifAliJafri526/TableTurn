import { randomUUID } from "node:crypto";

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

export class DailyLimitExceededError extends Error {
  constructor(
    public readonly menuItemId: string
  ) {
    super("Daily limit reached for one or more menu items");
    this.name = "DailyLimitExceededError";
  }
}

/**
 * The Annapoorna business day runs from 6:00 AM IST
 * until 5:59 AM IST the following calendar day.
 *
 * The returned Date represents UTC midnight for the
 * corresponding business date, suitable for PostgreSQL DATE.
 */
export function getBusinessDate(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  const hour = Number(values.hour);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (hour < 6) {
    date.setUTCDate(date.getUTCDate() - 1);
  }

  return date;
}

type DailyReservation = {
  menuItemId: string;
  quantity: number;
  dailyLimit: number;
};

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

      // Validate all kitchen routing before reserving inventory.
      for (const requestedItem of input.items) {
        const menuItem = menuItemMap.get(
          requestedItem.menuItemId
        );

        if (!menuItem) {
          return null;
        }

        if (menuItem.isCombo) {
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
          if (
            !menuItem.stationId ||
            !menuItem.station ||
            menuItem.comboComponents.length > 0
          ) {
            return null;
          }
        }
      }

      // Aggregate consumption across direct items and combo components.
      // This prevents the same limited item from being under-counted
      // when it is ordered both directly and through a combo.
      const reservationMap = new Map<
        string,
        DailyReservation
      >();

      const addReservation = (
        menuItemId: string,
        quantity: number,
        dailyLimit: number | null
      ) => {
        if (dailyLimit === null) {
          return;
        }

        if (
          !Number.isSafeInteger(dailyLimit) ||
          dailyLimit < 0
        ) {
          throw new Error(
            `Invalid daily limit configured for menu item ${menuItemId}`
          );
        }

        const existing = reservationMap.get(menuItemId);

        const totalQuantity =
          (existing?.quantity ?? 0) + quantity;

        if (!Number.isSafeInteger(totalQuantity)) {
          throw new Error(
            `Daily reservation quantity overflow for ${menuItemId}`
          );
        }

        reservationMap.set(menuItemId, {
          menuItemId,
          quantity: totalQuantity,
          dailyLimit,
        });
      };

      for (const requestedItem of input.items) {
        const menuItem = menuItemMap.get(
          requestedItem.menuItemId
        );

        if (!menuItem) {
          throw new Error(
            "Validated menu item unexpectedly missing"
          );
        }

        // Count the combo itself if it has a daily limit.
        addReservation(
          menuItem.id,
          requestedItem.quantity,
          menuItem.dailyLimit
        );

        // Also count each limited component consumed by the combo.
        if (menuItem.isCombo) {
          for (const component of menuItem.comboComponents) {
            const child = component.componentMenuItem;

            const componentQuantity =
              requestedItem.quantity * component.quantity;

            addReservation(
              child.id,
              componentQuantity,
              child.dailyLimit
            );
          }
        }
      }

      // Use one business date for the entire transaction.
      const businessDate = getBusinessDate();

      // Deterministic ordering reduces the risk of deadlocks when
      // simultaneous orders reserve multiple limited menu items.
      const reservations = [...reservationMap.values()].sort(
        (a, b) => a.menuItemId.localeCompare(b.menuItemId)
      );

      // Atomic PostgreSQL upsert.
      //
      // The update succeeds only when:
      // existing soldCount + requested quantity <= dailyLimit.
      //
      // A zero-row RETURNING result means the limit was reached.
      for (const reservation of reservations) {
        const reservedRows = await tx.$queryRaw<
          { id: string }[]
        >`
          INSERT INTO "MenuItemDailySales" (
            "id",
            "outletId",
            "menuItemId",
            "businessDate",
            "dailyLimit",
            "soldCount",
            "createdAt",
            "updatedAt"
          )
          SELECT
            ${randomUUID()},
            ${input.outletId},
            ${reservation.menuItemId},
            ${businessDate}::date,
            ${reservation.dailyLimit},
            ${reservation.quantity},
            NOW(),
            NOW()
          WHERE
            ${reservation.quantity} <= ${reservation.dailyLimit}
          ON CONFLICT ("menuItemId", "businessDate")
          DO UPDATE SET
            "soldCount" =
              "MenuItemDailySales"."soldCount"
              + EXCLUDED."soldCount",
            "dailyLimit" = EXCLUDED."dailyLimit",
            "updatedAt" = NOW()
          WHERE
            "MenuItemDailySales"."outletId" =
              EXCLUDED."outletId"
            AND
            "MenuItemDailySales"."soldCount"
              + EXCLUDED."soldCount"
              <= EXCLUDED."dailyLimit"
          RETURNING "id"
        `;

        if (reservedRows.length !== 1) {
          // Throwing is essential: it rolls back earlier reservations
          // and all subsequent order/ticket writes in this transaction.
          throw new DailyLimitExceededError(
            reservation.menuItemId
          );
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
      // transaction as the order and inventory reservations.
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
