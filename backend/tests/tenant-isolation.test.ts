import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { orderRepository } from "../src/repositories/order.repository";

describe("Multi-tenant outlet isolation", () => {
  it("returns 404 when Company A staff requests Company B's outlet", async () => {
    const outletRepository = {
      findByIdForCompany: vi.fn().mockResolvedValue(null),
    };

    const orderRepository = {
      create: vi.fn().mockResolvedValue(null),
    };

    const authenticate = vi.fn((req: any, _res: any, next: any) => {
      req.user = {
        staffId: "staff-a",
        companyId: "company-a",
        outletId: "outlet-a",
        role: "OUTLET_MANAGER",
      };
      next();
    });

    const app = createApp({
      outletRepository,
      orderRepository,
      authenticate,
    });

    const response = await request(app)
      .get("/api/outlets/outlet-b")
      .set("Authorization", "Bearer company-a-token");

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      message: "Outlet not found",
    });

    expect(outletRepository.findByIdForCompany).toHaveBeenCalledWith(
      "outlet-b",
      "company-a"
    );
  });
});
