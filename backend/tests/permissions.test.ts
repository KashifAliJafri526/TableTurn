import { describe, it, expect } from "vitest";
import { StaffRole } from "@prisma/client";
import {
  canPerform,
  canAccessOutlet,
  isCompanyWideRole,
} from "../src/auth/permissions";

describe("TableTurn role permissions", () => {
  it("Administrator can manage outlets, staff, menu, prices and settings", () => {
    const permissions = [
      "outlets:manage",
      "staff:manage",
      "menu:manage",
      "prices:manage",
      "settings:manage",
    ] as const;

    for (const permission of permissions) {
      expect(canPerform(StaffRole.ADMINISTRATOR, permission)).toBe(true);
    }
  });

  it("Outlet Manager can manage outlet operations", () => {
    expect(
      canPerform(StaffRole.OUTLET_MANAGER, "items:sold-out:update")
    ).toBe(true);

    expect(
      canPerform(StaffRole.OUTLET_MANAGER, "outlets:daily-limits:update")
    ).toBe(true);

    expect(
      canPerform(StaffRole.OUTLET_MANAGER, "outlets:day:close")
    ).toBe(true);

    expect(
      canPerform(StaffRole.OUTLET_MANAGER, "orders:cancel:after-kitchen")
    ).toBe(true);

    expect(
      canPerform(StaffRole.OUTLET_MANAGER, "staff:manage")
    ).toBe(false);
  });

  it("Cashier can create counter orders and record payment mode", () => {
    expect(
      canPerform(StaffRole.CASHIER, "orders:counter:create")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CASHIER, "tokens:print")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CASHIER, "payments:record")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CASHIER, "orders:cancel:before-kitchen")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CASHIER, "orders:cancel:after-kitchen")
    ).toBe(false);
  });

  it("Captain can manage table orders", () => {
    expect(
      canPerform(StaffRole.CAPTAIN, "orders:table:create")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CAPTAIN, "orders:qr:confirm")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CAPTAIN, "tables:close")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CAPTAIN, "orders:cancel:before-kitchen")
    ).toBe(true);

    expect(
      canPerform(StaffRole.CAPTAIN, "payments:record")
    ).toBe(false);
  });

  it("Kitchen Station can see assigned tickets and mark them ready", () => {
    expect(
      canPerform(StaffRole.KITCHEN_STATION, "kitchen:tickets:read:assigned")
    ).toBe(true);

    expect(
      canPerform(StaffRole.KITCHEN_STATION, "kitchen:tickets:mark-ready")
    ).toBe(true);

    expect(
      canPerform(StaffRole.KITCHEN_STATION, "kitchen:tickets:read:all")
    ).toBe(false);
  });

  it("Head Chef can view all station tickets and mark items sold out", () => {
    expect(
      canPerform(StaffRole.HEAD_CHEF, "kitchen:tickets:read:all")
    ).toBe(true);

    expect(
      canPerform(StaffRole.HEAD_CHEF, "items:sold-out:update")
    ).toBe(true);

    expect(
      canPerform(StaffRole.HEAD_CHEF, "staff:manage")
    ).toBe(false);
  });

  it("Viewer can read reports but cannot modify data", () => {
    expect(
      canPerform(StaffRole.VIEWER, "reports:read")
    ).toBe(true);

    expect(
      canPerform(StaffRole.VIEWER, "menu:manage")
    ).toBe(false);

    expect(
      canPerform(StaffRole.VIEWER, "orders:counter:create")
    ).toBe(false);
  });
});

describe("Outlet access restrictions", () => {
  it("Administrator can access multiple outlets", () => {
    expect(
      canAccessOutlet(StaffRole.ADMINISTRATOR, null, "outlet-b")
    ).toBe(true);
  });

  it("Head Chef can access multiple outlets", () => {
    expect(
      canAccessOutlet(StaffRole.HEAD_CHEF, null, "outlet-b")
    ).toBe(true);
  });

  it("Outlet-scoped staff can access their assigned outlet", () => {
    expect(
      canAccessOutlet(StaffRole.CASHIER, "outlet-a", "outlet-a")
    ).toBe(true);
  });

  it("Outlet-scoped staff cannot access another outlet", () => {
    expect(
      canAccessOutlet(StaffRole.CASHIER, "outlet-a", "outlet-b")
    ).toBe(false);
  });

  it("Staff without an assigned outlet cannot access an outlet", () => {
    expect(
      canAccessOutlet(StaffRole.CAPTAIN, null, "outlet-a")
    ).toBe(false);
  });

  it("Only Administrator and Head Chef are company-wide roles", () => {
    expect(isCompanyWideRole(StaffRole.ADMINISTRATOR)).toBe(true);
    expect(isCompanyWideRole(StaffRole.HEAD_CHEF)).toBe(true);
    expect(isCompanyWideRole(StaffRole.OUTLET_MANAGER)).toBe(false);
    expect(isCompanyWideRole(StaffRole.CASHIER)).toBe(false);
    expect(isCompanyWideRole(StaffRole.CAPTAIN)).toBe(false);
    expect(isCompanyWideRole(StaffRole.KITCHEN_STATION)).toBe(false);
    expect(isCompanyWideRole(StaffRole.VIEWER)).toBe(false);
  });
});