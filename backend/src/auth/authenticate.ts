import type { Request, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import type { StaffRole } from "@prisma/client";

export interface AuthenticatedStaff {
  staffId: string;
  companyId: string;
  outletId: string | null;
  stationId: string | null;
  role: StaffRole;
}

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedStaff;
}

interface StaffLookup {
  findActiveById(staffId: string): Promise<{
    id: string;
    companyId: string;
    outletId?: string | null;
    stationId?: string | null;
    role: StaffRole;
    isActive: boolean;
  } | null>;
}

interface JwtClaims {
  sub?: string;
}

export function createAuthenticate(
  staffRepository: StaffLookup,
  secret: string
): RequestHandler {
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("JWT_SECRET must contain at least 32 bytes");
  }

  return async (req, res, next) => {
    try {
      const authorization = req.headers.authorization;

      if (!authorization?.startsWith("Bearer ")) {
        res.status(401).json({
          success: false,
          message: "Authentication token required",
        });
        return;
      }

      const token = authorization.slice(7).trim();

      if (!token) {
        res.status(401).json({
          success: false,
          message: "Authentication token required",
        });
        return;
      }

      const claims = jwt.verify(token, secret, {
        algorithms: ["HS256"],
      }) as JwtClaims;

      if (typeof claims.sub !== "string" || claims.sub.length === 0) {
        res.status(401).json({
          success: false,
          message: "Invalid authentication token",
        });
        return;
      }

      const staff = await staffRepository.findActiveById(claims.sub);

      if (!staff || !staff.isActive) {
        res.status(401).json({
          success: false,
          message: "Invalid or inactive staff account",
        });
        return;
      }

      (req as AuthenticatedRequest).user = {
        staffId: staff.id,
        companyId: staff.companyId,
        outletId: staff.outletId ?? null,
        stationId: staff.stationId ?? null,
        role: staff.role,
      };

      next();
    } catch (error) {
      if (
        error instanceof jwt.JsonWebTokenError ||
        error instanceof jwt.TokenExpiredError ||
        error instanceof jwt.NotBeforeError
      ) {
        res.status(401).json({
          success: false,
          message: "Invalid or expired authentication token",
        });
        return;
      }

      next(error);
    }
  };
}
