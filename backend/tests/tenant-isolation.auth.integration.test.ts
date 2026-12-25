import { describe, it, expect } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { StaffRole } from "@prisma/client";

import { prisma } from "../src/db/prisma";
import { createApp } from "../src/app";
import { createAuthenticate } from "../src/auth/authenticate";
import { outletRepository } from "../src/repositories/outlet.repository";
import { staffRepository } from "../src/repositories/staff.repository";
import { orderRepository } from "../src/repositories/order.repository";

const SECRET = "integration-test-secret-for-tableturn-123456789";

describe("Authenticated tenant isolation (PostgreSQL)", () => {
  it("returns 404 when Company A staff requests Company B outlet", async () => {
    const companyIds: string[] = [];

    try {
      const companyA = await prisma.company.create({
        data: { name: "Integration Company A" },
      });
      companyIds.push(companyA.id);

      const companyB = await prisma.company.create({
        data: { name: "Integration Company B" },
      });
      companyIds.push(companyB.id);

      const staffA = await prisma.staff.create({
        data: {
          name: "Integration Staff A",
          role: StaffRole.OUTLET_MANAGER,
          companyId: companyA.id,
        },
      });

      const outletB = await prisma.outlet.create({
        data: {
          name: "Company B Test Outlet",
          companyId: companyB.id,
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
          subject: staffA.id,
          expiresIn: "15m",
          algorithm: "HS256",
        }
      );

      const response = await request(app)
        .get(`/api/outlets/${outletB.id}`)
        .set("Authorization", `Bearer ${token}`);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        success: false,
        message: "Outlet not found",
      });
    } finally {
      if (companyIds.length > 0) {
        await prisma.company.deleteMany({
          where: {
            id: { in: companyIds },
          },
        });
      }
    }
  });
});
