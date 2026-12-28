
import {
  afterEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";

import request from "supertest";
import jwt from "jsonwebtoken";

import {
  StaffRole,
  OrderSource,
} from "@prisma/client";

import { prisma } from "../src/db/prisma";
import { createApp } from "../src/app";
import { createAuthenticate } from "../src/auth/authenticate";

import { outletRepository } from "../src/repositories/outlet.repository";
import { staffRepository } from "../src/repositories/staff.repository";
import { orderRepository,getBusinessDate} from "../src/repositories/order.repository";

const SECRET = "tableturn-order-integration-test-secret-123456789";
vi.setConfig({
  testTimeout: 15000,
  hookTimeout: 15000,
});



async function createFixture(role: StaffRole = StaffRole.CASHIER) {
  const company = await prisma.company.create({
    data: {
      name: "Order Integration Test Company",
    },
  });



  const outletA = await prisma.outlet.create({
    data: {
      name: "Order Test Outlet A",
      companyId: company.id,
    },
  });

  const outletB = await prisma.outlet.create({
    data: {
      name: "Order Test Outlet B",
      companyId: company.id,
    },
  });

  const stationA = await prisma.station.create({
    data: {
      name: "Dosa Station",
      companyId: company.id,
      outletId: outletA.id,
    },
  });

  const stationB = await prisma.station.create({
    data: {
      name: "Idli Station",
      companyId: company.id,
      outletId: outletB.id,
    },
  });

  const stationC = await prisma.station.create({
    data: {
      name: "Beverage Station",
      companyId: company.id,
      outletId: outletA.id,
    },
  });

  const staff = await prisma.staff.create({
    data: {
      name: "Order Test Staff",
      companyId: company.id,
      outletId: outletA.id,
      role,
    },
  });

  const menuItemA = await prisma.menuItem.create({
    data: {
      name: "Test Masala Dosa",
      companyId: company.id,
      outletId: outletA.id,
      stationId: stationA.id,
      price: "125.50",
      isAvailable: true,
    },
  });

  const menuItemB = await prisma.menuItem.create({
    data: {
      name: "Test Idli",
      companyId: company.id,
      outletId: outletB.id,
      stationId: stationB.id,
      price: "60.00",
      isAvailable: true,
    },
  });

  const unavailableItem = await prisma.menuItem.create({
    data: {
      name: "Unavailable Item",
      companyId: company.id,
      outletId: outletA.id,
      stationId: stationA.id,
      price: "80.00",
      isAvailable: false,
    },
  });

  const coffeeItem = await prisma.menuItem.create({
    data: {
      name: "Test Filter Coffee",
      shortName: "Filter Coffee",
      companyId: company.id,
      outletId: outletA.id,
      stationId: stationC.id,
      price: "30.00",
      isAvailable: true,
    },
  });

  const comboItem = await prisma.menuItem.create({
    data: {
      name: "Test Dosa Combo",
      companyId: company.id,
      outletId: outletA.id,
      price: "180.00",
      isAvailable: true,
      isCombo: true,
    },
  });

  await prisma.menuItemComponent.createMany({
    data: [
      {
        outletId: outletA.id,
        comboMenuItemId: comboItem.id,
        componentMenuItemId: menuItemA.id,
        quantity: 2,
      },
      {
        outletId: outletA.id,
        comboMenuItemId: comboItem.id,
        componentMenuItemId: coffeeItem.id,
        quantity: 1,
      },
    ],
  });

  const authenticate = createAuthenticate(
    staffRepository,
    SECRET
  );

  const app = createApp({
    outletRepository,
    orderRepository,
    authenticate,
  });

  const token = jwt.sign(
    {},
    SECRET,
    {
      subject: staff.id,
      expiresIn: "15m",
      algorithm: "HS256",
    }
  );

  return {
    app,
    token,
    company,
    outletA,
    outletB,
    staff,
    stationA,
    stationB,
    stationC,
    menuItemA,
    menuItemB,
    unavailableItem,
    coffeeItem,
    comboItem,
  };
}

afterEach(async () => {
  // Clean up all fixtures from this integration test.
  // This also removes records left behind by previous failed runs.
  const companies = await prisma.company.findMany({
    where: {
      name: "Order Integration Test Company",
    },
    select: {
      id: true,
    },
  });

  for (const company of companies) {
    const outlets = await prisma.outlet.findMany({
      where: {
        companyId: company.id,
      },
      select: {
        id: true,
      },
    });

    const outletIds = outlets.map((outlet) => outlet.id);

    const orders = await prisma.order.findMany({
      where: {
        companyId: company.id,
      },
      select: {
        id: true,
      },
    });

    const orderIds = orders.map((order) => order.id);

    // Delete dependent kitchen ticket items first.
    await prisma.kitchenTicketItem.deleteMany({
      where: {
        orderId: {
          in: orderIds,
        },
      },
    });

    // Delete kitchen tickets.
    await prisma.kitchenTicket.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    // Remove combo relationships before deleting menu items.
    await prisma.menuItemComponent.deleteMany({
      where: {
        outletId: {
          in: outletIds,
        },
      },
    });

    // Delete orders and their order items.
    await prisma.order.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    // Menu items reference stations.
    await prisma.menuItem.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    // Stations can now be safely deleted.
    await prisma.station.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    await prisma.company.delete({
      where: {
        id: company.id,
      },
    });
  }
});

describe("Order creation API (PostgreSQL)", () => {
  it("creates an order using database prices and creates its kitchen ticket", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemA.id,
            quantity: 2,

            // These values must be ignored by the backend.
            price: 1,
            unitPrice: 1,
            subtotal: 2,
          },
        ],

        // Client-supplied total must also be ignored.
        total: 2,
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);

    const createdOrder = response.body.data;

    expect(createdOrder.source).toBe("COUNTER");
    expect(Number(createdOrder.total)).toBe(251);

    expect(createdOrder.items).toHaveLength(1);
    expect(Number(createdOrder.items[0].unitPrice)).toBe(125.5);
    expect(Number(createdOrder.items[0].subtotal)).toBe(251);
    expect(createdOrder.items[0].quantity).toBe(2);

    // One regular item should create one ticket for its station.
    expect(createdOrder.kitchenTickets).toHaveLength(1);

    const ticket = createdOrder.kitchenTickets[0];

    expect(ticket.stationId).toBe(fixture.stationA.id);
    expect(ticket.station.name).toBe("Dosa Station");
    expect(ticket.status).toBe("PENDING");
    expect(ticket.items).toHaveLength(1);
    expect(ticket.items[0].menuItemId).toBe(fixture.menuItemA.id);
    expect(ticket.items[0].quantity).toBe(2);

    // Verify the actual database record.
    const savedOrder = await prisma.order.findUnique({
      where: {
        id: createdOrder.id,
      },
      include: {
        items: true,
        kitchenTickets: {
          include: {
            items: true,
          },
        },
      },
    });

    expect(savedOrder).not.toBeNull();
    expect(Number(savedOrder!.total)).toBe(251);
    expect(savedOrder!.items).toHaveLength(1);
    expect(Number(savedOrder!.items[0].unitPrice)).toBe(125.5);
    expect(Number(savedOrder!.items[0].subtotal)).toBe(251);
    expect(savedOrder!.kitchenTickets).toHaveLength(1);
    expect(savedOrder!.kitchenTickets[0].items).toHaveLength(1);
  });

  it("creates separate station tickets for combo components without charging component prices", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.comboItem.id,
            quantity: 2,
          },
        ],
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);

    const createdOrder = response.body.data;

    // Combo price is charged once per combo.
    expect(Number(createdOrder.total)).toBe(360);
    expect(createdOrder.items).toHaveLength(1);
    expect(createdOrder.items[0].menuItemId).toBe(
      fixture.comboItem.id
    );
    expect(Number(createdOrder.items[0].unitPrice)).toBe(180);
    expect(Number(createdOrder.items[0].subtotal)).toBe(360);
    expect(createdOrder.items[0].quantity).toBe(2);

    // Two component stations should receive two tickets.
    expect(createdOrder.kitchenTickets).toHaveLength(2);

    const dosaTicket = createdOrder.kitchenTickets.find(
      (ticket: { stationId: string }) =>
        ticket.stationId === fixture.stationA.id
    );

    const beverageTicket = createdOrder.kitchenTickets.find(
      (ticket: { stationId: string }) =>
        ticket.stationId === fixture.stationC.id
    );

    expect(dosaTicket).toBeDefined();
    expect(beverageTicket).toBeDefined();

    // Two combos x two dosas per combo = four dosas.
    expect(dosaTicket.items).toHaveLength(1);
    expect(dosaTicket.items[0].menuItemId).toBe(
      fixture.menuItemA.id
    );
    expect(dosaTicket.items[0].quantity).toBe(4);

    // Two combos x one coffee per combo = two coffees.
    expect(beverageTicket.items).toHaveLength(1);
    expect(beverageTicket.items[0].menuItemId).toBe(
      fixture.coffeeItem.id
    );
    expect(beverageTicket.items[0].quantity).toBe(2);

    // Both component tickets refer to the original priced combo line.
    expect(dosaTicket.items[0].orderItemId).toBe(
      createdOrder.items[0].id
    );
    expect(beverageTicket.items[0].orderItemId).toBe(
      createdOrder.items[0].id
    );

    // Verify persisted ticket data.
    const savedOrder = await prisma.order.findUnique({
      where: {
        id: createdOrder.id,
      },
      include: {
        kitchenTickets: {
          include: {
            items: true,
          },
        },
      },
    });

    expect(savedOrder).not.toBeNull();
    expect(savedOrder!.kitchenTickets).toHaveLength(2);

    const savedTicketQuantities = savedOrder!.kitchenTickets
      .flatMap((ticket) => ticket.items)
      .map((item) => item.quantity)
      .sort((a, b) => a - b);

    expect(savedTicketQuantities).toEqual([2, 4]);
  });

  it("rejects unavailable menu items", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.unavailableItem.id,
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it("rejects menu items belonging to another outlet", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemB.id,
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it("rejects nonexistent menu items", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: "nonexistent-menu-item",
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it("rejects duplicate menu items", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemA.id,
            quantity: 1,
          },
          {
            menuItemId: fixture.menuItemA.id,
            quantity: 2,
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe(
      "Duplicate menu items are not allowed"
    );
  });

  it("rejects invalid quantities", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemA.id,
            quantity: -2,
          },
        ],
      });

    expect(response.status).toBe(400);
  });

  it("rejects staff without order creation permission", async () => {
    const fixture = await createFixture(StaffRole.VIEWER);

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemA.id,
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(403);
  });

  it("prevents staff from creating orders for another outlet", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletB.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemB.id,
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(403);
  });

  it("rejects requests without authentication", async () => {
    const fixture = await createFixture();

    const response = await request(fixture.app)
      .post("/api/orders")
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          {
            menuItemId: fixture.menuItemA.id,
            quantity: 1,
          },
        ],
      });

    expect(response.status).toBe(401);
  });

  it("allows only one simultaneous order for the final available item", async () => {
    const fixture = await createFixture();

    await prisma.menuItem.update({
      where: { id: fixture.menuItemA.id },
      data: { dailyLimit: 1 },
    });

    const submitOrder = () =>
      request(fixture.app)
        .post("/api/orders")
        .set("Authorization", `Bearer ${fixture.token}`)
        .send({
          outletId: fixture.outletA.id,
          source: OrderSource.COUNTER,
          items: [{ menuItemId: fixture.menuItemA.id, quantity: 1 }],
        });

    const responses = await Promise.all([
      submitOrder(),
      submitOrder(),
    ]);

    expect(responses.map((response) => response.status).sort())
      .toEqual([201, 409]);

    const sales = await prisma.menuItemDailySales.findMany({
      where: {
        outletId: fixture.outletA.id,
        menuItemId: fixture.menuItemA.id,
      },
    });

    expect(sales).toHaveLength(1);
    expect(sales[0].soldCount).toBe(1);
  });

  it("rejects an initial order whose quantity exceeds the daily limit", async () => {
    const fixture = await createFixture();

    await prisma.menuItem.update({
      where: { id: fixture.menuItemA.id },
      data: { dailyLimit: 1 },
    });

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [{ menuItemId: fixture.menuItemA.id, quantity: 2 }],
      });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("DAILY_LIMIT_REACHED");

    const sales = await prisma.menuItemDailySales.findMany({
      where: { menuItemId: fixture.menuItemA.id },
    });

    expect(sales).toHaveLength(0);
  });

  it("counts limited combo components against their own daily limits", async () => {
    const fixture = await createFixture();

    await prisma.menuItem.update({
      where: { id: fixture.menuItemA.id },
      data: { dailyLimit: 2 },
    });

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [{ menuItemId: fixture.comboItem.id, quantity: 1 }],
      });

    expect(response.status).toBe(201);

    const sales = await prisma.menuItemDailySales.findUnique({
      where: {
        menuItemId_businessDate: {
          menuItemId: fixture.menuItemA.id,
          businessDate: getBusinessDate(),
        },
      },
    });

    expect(sales).not.toBeNull();
    expect(sales?.soldCount).toBe(2);
    expect(sales?.dailyLimit).toBe(2);
  });

  it("rolls back earlier reservations when a later item exceeds its limit", async () => {
    const fixture = await createFixture();

    // The repository reserves items in menuItemId order.
    // Make the first item valid and the second item invalid.
    const [firstItem, secondItem] = [
      fixture.menuItemA,
      fixture.coffeeItem,
    ].sort((a, b) => a.id.localeCompare(b.id));

    await prisma.menuItem.update({
      where: { id: firstItem.id },
      data: { dailyLimit: 5 },
    });

    await prisma.menuItem.update({
      where: { id: secondItem.id },
      data: { dailyLimit: 1 },
    });

    const response = await request(fixture.app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${fixture.token}`)
      .send({
        outletId: fixture.outletA.id,
        source: OrderSource.COUNTER,
        items: [
          { menuItemId: firstItem.id, quantity: 1 },
          { menuItemId: secondItem.id, quantity: 2 },
        ],
      });

    expect(response.status).toBe(409);

    const sales = await prisma.menuItemDailySales.findMany({
      where: {
        menuItemId: {
          in: [firstItem.id, secondItem.id],
        },
      },
    });

    expect(sales).toHaveLength(0);
  });

  it("uses a business day that starts at 6:00 AM IST", () => {
    // 05:59:59.999 IST on December 28.
    const beforeBoundary = getBusinessDate(
      new Date("2026-12-28T00:29:59.999Z")
    );

    // Exactly 06:00:00 IST on December 28.
    const atBoundary = getBusinessDate(
      new Date("2026-12-28T00:30:00.000Z")
    );

    expect(beforeBoundary.toISOString()).toBe(
      "2026-12-27T00:00:00.000Z"
    );

    expect(atBoundary.toISOString()).toBe(
      "2026-12-28T00:00:00.000Z"
    );
  });

});
