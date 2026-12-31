import express, {
  type Request,
  type RequestHandler,
} from "express";
import type { Queue } from "bullmq";
import type { MenuImportJobData } from "./menu-import/types";

import {
  OrderSource,
  type StaffRole,
} from "@prisma/client";

import {
  canAccessOutlet,
  canPerform,
  type Permission,
} from "./auth/permissions";

import {
  DailyLimitExceededError,
  type CreateOrderInput,
} from "./repositories/order.repository";

import type { KitchenTicketRepository } from "./repositories/kitchen-ticket.repository";

interface StaffContext {
  staffId: string;
  companyId: string;
  outletId: string | null;
  stationId: string | null;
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
  kitchenTicketRepository?: KitchenTicketRepository;
  authenticate: RequestHandler;
  menuImportQueue?: Queue<MenuImportJobData>;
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
  kitchenTicketRepository,
  authenticate,
  menuImportQueue,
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

      const normalizedItems = items.map((item) => ({
        menuItemId: item.menuItemId.trim(),
        quantity: item.quantity,
      }));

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
      const permission = SOURCE_PERMISSIONS[orderSource];

      if (!canPerform(staff.role, permission)) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to create this order",
        });
      }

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

      // Create order with daily-limit error handling.
      let order: unknown | null;

      try {
        order = await orderRepository.create({
          companyId: staff.companyId,
          outletId: normalizedOutletId,
          staffId: staff.staffId,
          source: orderSource,
          items: normalizedItems,
        });
      } catch (error) {
        if (error instanceof DailyLimitExceededError) {
          return res.status(409).json({
            success: false,
            message:
              "Daily limit reached for one or more menu items",
            code: "DAILY_LIMIT_REACHED",
            menuItemId: error.menuItemId,
          });
        }

        throw error;
      }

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

  // Get kitchen tickets
  app.get(
    "/api/v1/kitchen/tickets",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      if (!kitchenTicketRepository) {
        return res.status(503).json({
          success: false,
          message: "Kitchen ticket service is unavailable",
        });
      }

      const requestedStation = req.query.station;

      if (
        requestedStation !== undefined &&
        typeof requestedStation !== "string"
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid station query parameter",
        });
      }

      let scope: {
        companyId: string;
        outletId?: string;
        stationId?: string;
      };

      if (
        canPerform(staff.role, "kitchen:tickets:read:assigned")
      ) {
        if (!staff.outletId || !staff.stationId) {
          return res.status(403).json({
            success: false,
            message:
              "No kitchen station is assigned to this staff member",
          });
        }

        if (
          requestedStation &&
          requestedStation !== staff.stationId
        ) {
          return res.status(403).json({
            success: false,
            message:
              "You cannot access another kitchen station",
          });
        }

        scope = {
          companyId: staff.companyId,
          outletId: staff.outletId,
          stationId: staff.stationId,
        };
      } else if (
        canPerform(staff.role, "kitchen:tickets:read:all")
      ) {
        scope = {
          companyId: staff.companyId,
          ...(requestedStation
            ? { stationId: requestedStation }
            : {}),
        };
      } else {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to view kitchen tickets",
        });
      }

      const tickets = await kitchenTicketRepository.findMany(scope);

      return res.status(200).json({
        success: true,
        data: tickets,
      });
    }
  );

  // Mark a kitchen ticket ready or undo ready
  app.post(
    "/api/v1/kitchen/tickets/:id/ready",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      if (!kitchenTicketRepository) {
        return res.status(503).json({
          success: false,
          message: "Kitchen ticket service is unavailable",
        });
      }

      if (
        !canPerform(staff.role, "kitchen:tickets:mark-ready")
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to update kitchen tickets",
        });
      }

      if (!staff.outletId || !staff.stationId) {
        return res.status(403).json({
          success: false,
          message:
            "No kitchen station is assigned to this staff member",
        });
      }

      const ticketId = req.params.id;

      if (
        typeof ticketId !== "string" ||
        !ticketId.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "A valid ticket ID is required",
        });
      }

      const action = req.body?.action ?? "MARK_READY";

      if (
        action !== "MARK_READY" &&
        action !== "UNDO_READY"
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid action. Use MARK_READY or UNDO_READY",
        });
      }

      const scope = {
        companyId: staff.companyId,
        outletId: staff.outletId,
        stationId: staff.stationId,
      };

      const result =
        action === "MARK_READY"
          ? await kitchenTicketRepository.markReady(
              ticketId.trim(),
              scope
            )
          : await kitchenTicketRepository.undoReady(
              ticketId.trim(),
              scope
            );

      if (result.kind === "not_found") {
        return res.status(404).json({
          success: false,
          message: "Kitchen ticket not found",
        });
      }

      if (result.kind === "already_ready") {
        return res.status(409).json({
          success: false,
          message: "Kitchen ticket is already ready",
        });
      }

      if (result.kind === "not_ready") {
        return res.status(409).json({
          success: false,
          message: "Kitchen ticket is not ready",
        });
      }

      if (result.kind === "undo_expired") {
        return res.status(409).json({
          success: false,
          message: "The 60-second undo window has expired",
        });
      }

      if (result.kind === "undo_used") {
        return res.status(409).json({
          success: false,
          message: "The undo action has already been used",
        });
      }

      return res.status(200).json({
        success: true,
        message:
          action === "MARK_READY"
            ? "Kitchen ticket marked as ready"
            : "Kitchen ticket readiness undone",
        data: result.data,
      });
    }
  );


  // Queue a company-scoped menu dry-run import
  app.post(
    "/api/v1/imports/menu",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
      }

      if (!canPerform(staff.role, "menu:manage")) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to manage menu imports",
        });
      }

      if (!menuImportQueue) {
        return res.status(503).json({
          success: false,
          message: "Menu import queue is unavailable",
        });
      }

      const job = await menuImportQueue.add(
        "dry-run",
        { companyId: staff.companyId, requestedBy: staff.staffId },
        { removeOnComplete: 50, removeOnFail: 20 }
      );

      return res.status(202).json({
        success: true,
        jobId: job.id,
        statusUrl: `/api/v1/imports/menu/${job.id}`,
        dryRun: true,
      });
    }
  );

  // Read a menu import report only within the requesting company
  app.get(
    "/api/v1/imports/menu/:id",
    authenticate,
    async (req, res) => {
      const staff = (req as AuthenticatedRequest).user;

      if (!staff) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
      }

      if (!canPerform(staff.role, "menu:manage")) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to view menu imports",
        });
      }

      if (!menuImportQueue) {
        return res.status(503).json({
          success: false,
          message: "Menu import queue is unavailable",
        });
      }

      const jobId = req.params.id;
      const job = await menuImportQueue.getJob(jobId);

      if (!job || job.data.companyId !== staff.companyId) {
        return res.status(404).json({
          success: false,
          message: "Menu import job not found",
        });
      }

      return res.status(200).json({
        success: true,
        jobId,
        state: await job.getState(),
        report: job.returnvalue ?? null,
        error: job.failedReason || null,
      });
    }
  );
  return app;
}

