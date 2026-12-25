import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { createAuthenticate } from "../src/auth/authenticate";
import type { StaffRole } from "@prisma/client";

const SECRET = "test-secret-for-tableturn-authentication-123456789";

const activeStaff = {
  id: "staff-1",
  companyId: "company-a",
  outletId: "outlet-a",
  role: "OUTLET_MANAGER" as StaffRole,
  isActive: true,
};

function createTestApp(staff: typeof activeStaff | null) {
  const staffRepository = {
    findActiveById: vi.fn().mockResolvedValue(staff),
  };

  const outletRepository = {
    findByIdForCompany: vi.fn().mockResolvedValue({
      id: "outlet-a",
      companyId: "company-a",
      name: "T. Nagar",
    }),
  };

  // Mock order repository for app dependency injection.
  const orderRepository = {
    create: vi.fn().mockResolvedValue(null),
  };

  const authenticate = createAuthenticate(
    staffRepository,
    SECRET
  );

  const app = createApp({
    outletRepository,
    orderRepository,
    authenticate,
  });

  return {
    app,
    staffRepository,
    outletRepository,
    orderRepository,
  };
}

describe("JWT authentication", () => {
  it("rejects requests without a token", async () => {
    const { app, staffRepository } = createTestApp(activeStaff);

    const response = await request(app)
      .get("/api/outlets/outlet-a");

    expect(response.status).toBe(401);
    expect(staffRepository.findActiveById).not.toHaveBeenCalled();
  });

  it("rejects an invalid token", async () => {
    const { app, staffRepository } = createTestApp(activeStaff);

    const response = await request(app)
      .get("/api/outlets/outlet-a")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(staffRepository.findActiveById).not.toHaveBeenCalled();
  });

  it("rejects an expired token", async () => {
    const { app, staffRepository } = createTestApp(activeStaff);

    const token = jwt.sign(
      {},
      SECRET,
      {
        subject: "staff-1",
        expiresIn: -10,
        algorithm: "HS256",
      }
    );

    const response = await request(app)
      .get("/api/outlets/outlet-a")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(staffRepository.findActiveById).not.toHaveBeenCalled();
  });

  it("rejects inactive or nonexistent staff", async () => {
    const { app, staffRepository } = createTestApp(null);

    const token = jwt.sign(
      {},
      SECRET,
      {
        subject: "inactive-staff",
        expiresIn: "15m",
        algorithm: "HS256",
      }
    );

    const response = await request(app)
      .get("/api/outlets/outlet-a")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(staffRepository.findActiveById)
      .toHaveBeenCalledWith("inactive-staff");
  });

  it("authenticates active staff using database company, role and outlet", async () => {
    const {
      app,
      staffRepository,
      outletRepository,
    } = createTestApp(activeStaff);

    const token = jwt.sign(
      {
        companyId: "company-b",
        role: "ADMINISTRATOR",
        outletId: "outlet-b",
      },
      SECRET,
      {
        subject: "staff-1",
        expiresIn: "15m",
        algorithm: "HS256",
      }
    );

    const response = await request(app)
      .get("/api/outlets/outlet-a")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);

    expect(staffRepository.findActiveById)
      .toHaveBeenCalledWith("staff-1");

    // Database company ID wins over the untrusted JWT claim.
    expect(outletRepository.findByIdForCompany)
      .toHaveBeenCalledWith("outlet-a", "company-a");
  });
});
