
import {
  KitchenTicketStatus,
  OrderStatus,
  Prisma,
} from "@prisma/client";

import { prisma } from "../db/prisma";

export interface KitchenTicketScope {
  companyId: string;
  outletId: string;
  stationId: string;
}

export interface KitchenTicketListScope {
  companyId: string;
  outletId?: string;
  stationId?: string;
}

export type KitchenTicketUpdateResult =
  | { kind: "updated"; data: unknown }
  | { kind: "not_found" }
  | { kind: "already_ready" }
  | { kind: "not_ready" }
  | { kind: "undo_expired" }
  | { kind: "undo_used" };

export class KitchenTicketRepository {
  async findMany(scope: KitchenTicketListScope) {
    return prisma.kitchenTicket.findMany({
      where: {
        companyId: scope.companyId,
        ...(scope.outletId ? { outletId: scope.outletId } : {}),
        ...(scope.stationId ? { stationId: scope.stationId } : {}),
      },
      orderBy: {
        createdAt: "asc",
      },
      include: {
        station: {
          select: {
            id: true,
            name: true,
          },
        },
        items: true,
        order: {
          select: {
            id: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async markReady(
    ticketId: string,
    scope: KitchenTicketScope
  ): Promise<KitchenTicketUpdateResult> {
    return prisma.$transaction(
      async (tx) => {
        const ticket = await tx.kitchenTicket.findFirst({
          where: {
            id: ticketId,
            companyId: scope.companyId,
            outletId: scope.outletId,
            stationId: scope.stationId,
          },
        });

        if (!ticket) {
          return { kind: "not_found" };
        }

        if (ticket.status === KitchenTicketStatus.READY) {
          return { kind: "already_ready" };
        }

        const now = new Date();

        const updated = await tx.kitchenTicket.updateMany({
          where: {
            id: ticket.id,
            companyId: scope.companyId,
            outletId: scope.outletId,
            stationId: scope.stationId,
            status: KitchenTicketStatus.PENDING,
          },
          data: {
            status: KitchenTicketStatus.READY,
            readyAt: now,
          },
        });

        if (updated.count !== 1) {
          return { kind: "already_ready" };
        }

        const remainingTickets = await tx.kitchenTicket.count({
          where: {
            orderId: ticket.orderId,
            outletId: ticket.outletId,
            companyId: ticket.companyId,
            status: {
              not: KitchenTicketStatus.READY,
            },
          },
        });

        if (remainingTickets === 0) {
          await tx.order.updateMany({
            where: {
              id: ticket.orderId,
              outletId: ticket.outletId,
              companyId: ticket.companyId,
              status: {
                in: [
                  OrderStatus.PENDING,
                  OrderStatus.CONFIRMED,
                  OrderStatus.PREPARING,
                ],
              },
            },
            data: {
              status: OrderStatus.READY,
            },
          });
        }

        const result = await tx.kitchenTicket.findUniqueOrThrow({
          where: {
            id: ticket.id,
          },
          include: {
            station: {
              select: {
                id: true,
                name: true,
              },
            },
            items: true,
            order: {
              select: {
                id: true,
                status: true,
                createdAt: true,
              },
            },
          },
        });

        return {
          kind: "updated",
          data: result,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );
  }

  async undoReady(
    ticketId: string,
    scope: KitchenTicketScope
  ): Promise<KitchenTicketUpdateResult> {
    return prisma.$transaction(
      async (tx) => {
        const ticket = await tx.kitchenTicket.findFirst({
          where: {
            id: ticketId,
            companyId: scope.companyId,
            outletId: scope.outletId,
            stationId: scope.stationId,
          },
        });

        if (!ticket) {
          return { kind: "not_found" };
        }

        if (ticket.readyUndoUsed) {
          return { kind: "undo_used" };
        }

        if (
          ticket.status !== KitchenTicketStatus.READY ||
          !ticket.readyAt
        ) {
          return { kind: "not_ready" };
        }

        const now = new Date();
        const elapsed = now.getTime() - ticket.readyAt.getTime();

        if (elapsed > 60_000 || elapsed < 0) {
          return { kind: "undo_expired" };
        }

        const updated = await tx.kitchenTicket.updateMany({
          where: {
            id: ticket.id,
            companyId: scope.companyId,
            outletId: scope.outletId,
            stationId: scope.stationId,
            status: KitchenTicketStatus.READY,
            readyUndoUsed: false,
            readyAt: ticket.readyAt,
          },
          data: {
            status: KitchenTicketStatus.PENDING,
            readyAt: null,
            readyUndoUsed: true,
          },
        });

        if (updated.count !== 1) {
          return { kind: "undo_used" };
        }

        await tx.order.updateMany({
          where: {
            id: ticket.orderId,
            outletId: ticket.outletId,
            companyId: ticket.companyId,
            status: OrderStatus.READY,
          },
          data: {
            status: OrderStatus.PREPARING,
          },
        });

        const result = await tx.kitchenTicket.findUniqueOrThrow({
          where: {
            id: ticket.id,
          },
          include: {
            station: {
              select: {
                id: true,
                name: true,
              },
            },
            items: true,
            order: {
              select: {
                id: true,
                status: true,
                createdAt: true,
              },
            },
          },
        });

        return {
          kind: "updated",
          data: result,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );
  }
}

export const kitchenTicketRepository =
  new KitchenTicketRepository();
