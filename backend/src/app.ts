import express, { Request, RequestHandler } from "express";

interface StaffContext {
  staffId: string;
  companyId: string;
  role: string;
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

interface AppDependencies {
  outletRepository: OutletRepository;
  authenticate: RequestHandler;
}

export function createApp({
  outletRepository,
  authenticate,
}: AppDependencies) {
  const app = express();

  app.use(express.json());

  app.get("/", (_req, res) => {
    res.status(200).json({
      success: true,
      message: "TableTurn API is running",
    });
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({
      success: true,
      status: "healthy",
      service: "TableTurn API",
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    "/api/outlets/:outletId",
    authenticate,
    async (req, res) => {
      const authenticatedRequest = req as AuthenticatedRequest;
      const staff = authenticatedRequest.user;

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

  return app;
}
