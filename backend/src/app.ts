import express, {
  type Request,
  type RequestHandler,
} from "express";

import {
  OrderSource,
  type StaffRole,
} from "@prisma/client";

import {
  canAccessOutlet,
  canPerform,
  type Permission,
} from "./auth/permissions";

import type { CreateOrderInput } from "./repositories/order.repository";

interface StaffContext {
  staffId: string;
  companyId: string;
  outletId: string | null;
  role: StaffRole;
}

interface AuthenticatedRequest extends Request {
  user?: StaffContext;
}

interface OutletRepository {
  findByIdForCompany(
    outletId: string,
    companyId: string
  ): Promise<unknown | null>;
}

interface OrderRepository {
  create(input: CreateOrderInput): Promise<unknown | null>;
}

interface AppDependencies {
  outletRepository: OutletRepository;
  orderRepository: OrderRepository;
  authenticate: RequestHandler;
}

const SOURCE_PERMISSIONS: Record<OrderSource, Permission> = {
  COUNTER: "orders:counter:create",
  CAPTAIN: "orders:table:create",
  TABLE_QR: "orders:qr:confirm",
  ORDER_DESK: "orders:counter:create",
};

export function createApp({
  outletRepository,
  orderRepository,
  authenticate,
}: AppDependencies) {
  const app = express();

  app.use(express.json());

  // Root endpoint
  app.get("/", (_req, res) => {
    res.status(200).json({
      success: true,
      message: "TableTurn API is running",
    });
  });

  // Health endpoint
  app.get("/health", (_req, res) => {
    res.status(200).json({
      success: true,
      status: "healthy",
      service: "TableTurn API",
      timestamp: new Date().toISOString(),
    });
  });

  // Get outlet with company-level tenant isolation
  app.get(
    "/api/outlets/:outletId",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const outlet = await outletRepository.findByIdForCompany(
        req.params.outletId,
        staff.companyId
      );

      if (!outlet) {
        return res.status(404).json({
          success: false,
          message: "Outlet not found",
        });
      }

      return res.status(200).json({
        success: true,
        data: outlet,
      });
    }
  );

  // Create order
  app.post(
    "/api/orders",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const body = req.body;

      // Validate request body
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid request body",
        });
      }

      const { outletId, source, items } = body;

      // Validate and normalize outlet ID
      if (
        typeof outletId !== "string" ||
        !outletId.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "A valid outletId is required",
        });
      }

      const normalizedOutletId = outletId.trim();

      // Validate order source
      if (
        typeof source !== "string" ||
        !Object.values(OrderSource).includes(
          source as OrderSource
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid order source",
        });
      }

      // Validate order items
      if (
        !Array.isArray(items) ||
        items.length === 0
      ) {
        return res.status(400).json({
          success: false,
          message: "At least one order item is required",
        });
      }

      const validItems = items.every(
        (item) =>
          item &&
          typeof item === "object" &&
          !Array.isArray(item) &&
          typeof item.menuItemId === "string" &&
          item.menuItemId.trim().length > 0 &&
          Number.isSafeInteger(item.quantity) &&
          item.quantity > 0
      );

      if (!validItems) {
        return res.status(400).json({
          success: false,
          message:
            "Each item needs a valid menuItemId and positive integer quantity",
        });
      }

      // Normalize menu item IDs
      const normalizedItems = items.map((item) => ({
        menuItemId: item.menuItemId.trim(),
        quantity: item.quantity,
      }));

      // Reject duplicate menu items
      const uniqueMenuItemIds = new Set(
        normalizedItems.map((item) => item.menuItemId)
      );

      if (
        uniqueMenuItemIds.size !== normalizedItems.length
      ) {
        return res.status(400).json({
          success: false,
          message: "Duplicate menu items are not allowed",
        });
      }

      const orderSource = source as OrderSource;

      // Check source-specific role permission
      const permission = SOURCE_PERMISSIONS[orderSource];

      if (!canPerform(staff.role, permission)) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to create this order",
        });
      }

      // Check staff outlet access
      if (
        !canAccessOutlet(
          staff.role,
          staff.outletId,
          normalizedOutletId
        )
      ) {
        return res.status(403).json({
          success: false,
          message: "You cannot access this outlet",
        });
      }

      // Verify outlet belongs to authenticated company
      const outlet = await outletRepository.findByIdForCompany(
        normalizedOutletId,
        staff.companyId
      );

      if (!outlet) {
        return res.status(404).json({
          success: false,
          message: "Outlet not found",
        });
      }

      // Build order exclusively from authenticated context
      // and validated request fields.
      // Client-supplied prices are never used.
      const order = await orderRepository.create({
        companyId: staff.companyId,
        outletId: normalizedOutletId,
        staffId: staff.staffId,
        source: orderSource,
        items: normalizedItems,
      });

      if (!order) {
        return res.status(400).json({
          success: false,
          message:
            "One or more menu items are unavailable or do not belong to this outlet",
        });
      }

      return res.status(201).json({
        success: true,
        message: "Order created successfully",
        data: order,
      });
    }
  );

  return app;
}
