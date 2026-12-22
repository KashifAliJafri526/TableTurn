import { StaffRole } from "@prisma/client";

export type Permission =
  | "outlets:manage"
  | "staff:manage"
  | "menu:manage"
  | "prices:manage"
  | "settings:manage"
  | "orders:counter:create"
  | "tokens:print"
  | "payments:record"
  | "orders:table:create"
  | "orders:qr:confirm"
  | "tables:close"
  | "orders:cancel:before-kitchen"
  | "orders:cancel:after-kitchen"
  | "kitchen:tickets:read:assigned"
  | "kitchen:tickets:read:all"
  | "kitchen:tickets:mark-ready"
  | "items:sold-out:update"
  | "outlets:daily-limits:update"
  | "outlets:day:close"
  | "reports:read";

export const ROLE_PERMISSIONS: Record<
  StaffRole,
  readonly Permission[]
> = {
  ADMINISTRATOR: [
    "outlets:manage",
    "staff:manage",
    "menu:manage",
    "prices:manage",
    "settings:manage",
  ],

  OUTLET_MANAGER: [
    "items:sold-out:update",
    "outlets:daily-limits:update",
    "outlets:day:close",
    "orders:cancel:after-kitchen",
  ],

  CASHIER: [
    "orders:counter:create",
    "tokens:print",
    "payments:record",
    "orders:cancel:before-kitchen",
  ],

  CAPTAIN: [
    "orders:table:create",
    "orders:qr:confirm",
    "tables:close",
    "orders:cancel:before-kitchen",
  ],

  KITCHEN_STATION: [
    "kitchen:tickets:read:assigned",
    "kitchen:tickets:mark-ready",
  ],

  HEAD_CHEF: [
    "kitchen:tickets:read:all",
    "items:sold-out:update",
  ],

  VIEWER: [
    "reports:read",
  ],
};

export function canPerform(
  role: StaffRole,
  permission: Permission
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

// Administrators and Head Chefs work across outlets.
// Other staff are restricted to their assigned outlet.
export function isCompanyWideRole(role: StaffRole): boolean {
  return (
    role === StaffRole.ADMINISTRATOR ||
    role === StaffRole.HEAD_CHEF
  );
}

export function canAccessOutlet(
  role: StaffRole,
  assignedOutletId: string | null,
  requestedOutletId: string
): boolean {
  if (isCompanyWideRole(role)) {
    return true;
  }

  return (
    assignedOutletId !== null &&
    assignedOutletId === requestedOutletId
  );
}