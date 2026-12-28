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
import { orderRepository } from "../src/repositories/order.repository";
import { kitchenTicketRepository } from "../src/repositories/kitchen-ticket.repository";

const SECRET = "tableturn-kitchen-integration-test-secret-123456789";

vi.setConfig({
  testTimeout: 20000,
  hookTimeout: 20000,
});

async function createFixture() {
  const company = await prisma.company.create({
    data: {
      name: "Kitchen Ticket Integration Test Company",
    },
  });

  const outlet = await prisma.outlet.create({
    data: {
      name: "Kitchen Test Outlet",
      companyId: company.id,
    },
  });

  const stationA = await prisma.station.create({
    data: {
      name: "Dosa Station",
      companyId: company.id,
      outletId: outlet.id,
    },
  });

  const stationB = await prisma.station.create({
    data: {
      name: "Beverage Station",
      companyId: company.id,
      outletId: outlet.id,
    },
  });

  const kitchenStaffA = await prisma.staff.create({
    data: {
      name: "Kitchen Staff A",
      companyId: company.id,
      outletId: outlet.id,
      stationId: stationA.id,
      role: StaffRole.KITCHEN_STATION,
    },
  });

  const kitchenStaffB = await prisma.staff.create({
    data: {
      name: "Kitchen Staff B",
      companyId: company.id,
      outletId: outlet.id,
      stationId: stationB.id,
      role: StaffRole.KITCHEN_STATION,
    },
  });

  const headChef = await prisma.staff.create({
    data: {
      name: "Head Chef",
      companyId: company.id,
      outletId: null,
      stationId: null,
      role: StaffRole.HEAD_CHEF,
    },
  });

  const viewer = await prisma.staff.create({
    data: {
      name: "Kitchen Viewer",
      companyId: company.id,
      outletId: outlet.id,
      role: StaffRole.VIEWER,
    },
  });

  const menuItemA = await prisma.menuItem.create({
    data: {
      name: "Test Dosa",
      companyId: company.id,
      outletId: outlet.id,
      stationId: stationA.id,
      price: "100.00",
      isAvailable: true,
    },
  });

  const menuItemB = await prisma.menuItem.create({
    data: {
      name: "Test Coffee",
      companyId: company.id,
      outletId: outlet.id,
      stationId: stationB.id,
      price: "40.00",
      isAvailable: true,
    },
  });

  async function createStaffApp(staffId: string) {
    const authenticate = createAuthenticate(
      staffRepository,
      SECRET
    );

    const app = createApp({
      outletRepository,
      orderRepository,
      kitchenTicketRepository,
      authenticate,
    });

    const token = jwt.sign(
      {},
      SECRET,
      {
        subject: staffId,
        expiresIn: "15m",
        algorithm: "HS256",
      }
    );

    return { app, token };
  }

  const kitchenA = await createStaffApp(kitchenStaffA.id);
  const kitchenB = await createStaffApp(kitchenStaffB.id);
  const chef = await createStaffApp(headChef.id);
  const viewerApp = await createStaffApp(viewer.id);

  async function createOrder() {
    const order = await orderRepository.create({
      companyId: company.id,
      outletId: outlet.id,
      staffId: kitchenStaffA.id,
      source: OrderSource.COUNTER,
      items: [
        {
          menuItemId: menuItemA.id,
          quantity: 1,
        },
        {
          menuItemId: menuItemB.id,
          quantity: 1,
        },
      ],
    });

    if (!order) {
      throw new Error("Could not create kitchen test order");
    }

    return order as {
      id: string;
      status: string;
      kitchenTickets: Array<{
        id: string;
        stationId: string;
        status: string;
      }>;
    };
  }

  return {
    company,
    outlet,
    stationA,
    stationB,
    kitchenStaffA,
    kitchenStaffB,
    kitchenA,
    kitchenB,
    chef,
    viewerApp,
    createOrder,
  };
}

afterEach(async () => {
  const companies = await prisma.company.findMany({
    where: {
      name: "Kitchen Ticket Integration Test Company",
    },
    select: {
      id: true,
    },
  });

  for (const company of companies) {
    await prisma.kitchenTicketItem.deleteMany({
      where: {
        ticket: {
          companyId: company.id,
        },
      },
    });

    await prisma.kitchenTicket.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    await prisma.order.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    await prisma.menuItem.deleteMany({
      where: {
        companyId: company.id,
      },
    });

    await prisma.staff.deleteMany({
      where: {
        companyId: company.id,
      },
    });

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

describe("Kitchen Ticket API (PostgreSQL)", () => {
  it("returns only tickets assigned to the kitchen staff station", async () => {
    const fixture = await createFixture();
    await fixture.createOrder();

    const response = await request(fixture.kitchenA.app)
      .get("/api/v1/kitchen/tickets")
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toHaveLength(1);

    expect(response.body.data[0].stationId).toBe(
      fixture.stationA.id
    );
  });

  it("allows Head Chef to view tickets across company stations", async () => {
    const fixture = await createFixture();
    await fixture.createOrder();

    const response = await request(fixture.chef.app)
      .get("/api/v1/kitchen/tickets")
      .set("Authorization", `Bearer ${fixture.chef.token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toHaveLength(2);
  });

  it("does not allow kitchen staff to view another station's tickets", async () => {
    const fixture = await createFixture();
    await fixture.createOrder();

    const response = await request(fixture.kitchenA.app)
      .get(`/api/v1/kitchen/tickets?station=${fixture.stationB.id}`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`);

    expect(response.status).toBe(403);
  });

  it("does not allow unauthorized staff to mark tickets ready", async () => {
    const fixture = await createFixture();
    const order = await fixture.createOrder();

    const ticket = order.kitchenTickets.find(
      (item) => item.stationId === fixture.stationA.id
    );

    expect(ticket).toBeDefined();

    const response = await request(fixture.viewerApp.app)
      .post(`/api/v1/kitchen/tickets/${ticket!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.viewerApp.token}`)
      .send({
        action: "MARK_READY",
      });

    expect(response.status).toBe(403);
  });

  it("marks tickets ready and updates the order only when every ticket is ready", async () => {
    const fixture = await createFixture();
    const order = await fixture.createOrder();

    const ticketA = order.kitchenTickets.find(
      (item) => item.stationId === fixture.stationA.id
    );

    const ticketB = order.kitchenTickets.find(
      (item) => item.stationId === fixture.stationB.id
    );

    expect(ticketA).toBeDefined();
    expect(ticketB).toBeDefined();

    const firstResponse = await request(fixture.kitchenA.app)
      .post(`/api/v1/kitchen/tickets/${ticketA!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`)
      .send({
        action: "MARK_READY",
      });

    expect(firstResponse.status).toBe(200);
    expect(firstResponse.body.data.status).toBe("READY");

    let savedOrder = await prisma.order.findUnique({
      where: {
        id: order.id,
      },
    });

    // The second station has not finished yet.
    expect(savedOrder!.status).not.toBe("READY");

    const secondResponse = await request(fixture.kitchenB.app)
      .post(`/api/v1/kitchen/tickets/${ticketB!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenB.token}`)
      .send({
        action: "MARK_READY",
      });

    expect(secondResponse.status).toBe(200);
    expect(secondResponse.body.data.status).toBe("READY");

    savedOrder = await prisma.order.findUnique({
      where: {
        id: order.id,
      },
    });

    expect(savedOrder!.status).toBe("READY");
  });

  it("allows a ticket to be undone only once within 60 seconds", async () => {
    const fixture = await createFixture();
    const order = await fixture.createOrder();

    const ticket = order.kitchenTickets.find(
      (item) => item.stationId === fixture.stationA.id
    );

    expect(ticket).toBeDefined();

    const readyResponse = await request(fixture.kitchenA.app)
      .post(`/api/v1/kitchen/tickets/${ticket!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`)
      .send({
        action: "MARK_READY",
      });

    expect(readyResponse.status).toBe(200);

    const undoResponse = await request(fixture.kitchenA.app)
      .post(`/api/v1/kitchen/tickets/${ticket!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`)
      .send({
        action: "UNDO_READY",
      });

    expect(undoResponse.status).toBe(200);
    expect(undoResponse.body.data.status).toBe("PENDING");

    const savedTicket = await prisma.kitchenTicket.findUnique({
      where: {
        id: ticket!.id,
      },
    });

    expect(savedTicket!.readyUndoUsed).toBe(true);
    expect(savedTicket!.readyAt).toBeNull();

    const secondUndoResponse = await request(fixture.kitchenA.app)
      .post(`/api/v1/kitchen/tickets/${ticket!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`)
      .send({
        action: "UNDO_READY",
      });

    expect(secondUndoResponse.status).toBe(409);
  });

  it("rejects undo after the 60-second window expires", async () => {
    const fixture = await createFixture();
    const order = await fixture.createOrder();

    const ticket = order.kitchenTickets.find(
      (item) => item.stationId === fixture.stationA.id
    );

    expect(ticket).toBeDefined();

    await prisma.kitchenTicket.update({
      where: {
        id: ticket!.id,
      },
      data: {
        status: "READY",
        readyAt: new Date(Date.now() - 61_000),
      },
    });

    const response = await request(fixture.kitchenA.app)
      .post(`/api/v1/kitchen/tickets/${ticket!.id}/ready`)
      .set("Authorization", `Bearer ${fixture.kitchenA.token}`)
      .send({
        action: "UNDO_READY",
      });

    expect(response.status).toBe(409);
    expect(response.body.message).toContain("60-second");

    const savedTicket = await prisma.kitchenTicket.findUnique({
      where: {
        id: ticket!.id,
      },
    });

    expect(savedTicket!.status).toBe("READY");
    expect(savedTicket!.readyUndoUsed).toBe(false);
  });
});
