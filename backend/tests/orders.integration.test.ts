import {
  afterEach,
  describe,
  it,
  expect,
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
import { orderRepository } from "../src/repositories/order.repository";

const SECRET = "tableturn-order-integration-test-secret-123456789";

let companyId: string | undefined;

async function createFixture(role: StaffRole = StaffRole.CASHIER) {
  const company = await prisma.company.create({
    data: {
      name: "Order Integration Test Company",
    },
  });

  companyId = company.id;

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
      price: "125.50",
      isAvailable: true,
    },
  });

  const menuItemB = await prisma.menuItem.create({
    data: {
      name: "Test Idli",
      companyId: company.id,
      outletId: outletB.id,
      price: "60.00",
      isAvailable: true,
    },
  });

  const unavailableItem = await prisma.menuItem.create({
    data: {
      name: "Unavailable Item",
      companyId: company.id,
      outletId: outletA.id,
      price: "80.00",
      isAvailable: false,
    },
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
    menuItemA,
    menuItemB,
    unavailableItem,
  };
}

afterEach(async () => {
  if (companyId) {
    // Orders reference the company with onDelete: Restrict.
    await prisma.order.deleteMany({
      where: { companyId },
    });

    await prisma.company.deleteMany({
      where: { id: companyId },
    });

    companyId = undefined;
  }
});

describe("Order creation API (PostgreSQL)", () => {
  it("creates an order using database prices, not client prices", async () => {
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

      console.log("ORDER CREATE RESPONSE:", {
        status: response.status,
         body: response.body,
          text: response.text,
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

    // Verify the actual database record.
    const savedOrder = await prisma.order.findUnique({
      where: {
        id: createdOrder.id,
      },
      include: {
        items: true,
      },
    });

    expect(savedOrder).not.toBeNull();
    expect(Number(savedOrder!.total)).toBe(251);
    expect(savedOrder!.items).toHaveLength(1);
    expect(Number(savedOrder!.items[0].unitPrice)).toBe(125.5);
    expect(Number(savedOrder!.items[0].subtotal)).toBe(251);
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
});
