import { Request, Response, NextFunction } from "express";
import { adminAuth, adminDb } from "../config/firebase";
import { sendError } from "../utils/apiResponse";
import { DealerStatus, UserRole } from "../types";

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  isAdmin: boolean;
  role: UserRole;
  dealerStatus: DealerStatus;
  name?: string;
  phone?: string;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

async function resolveUserContext(token: string): Promise<AuthenticatedUser> {
  const decodedToken = await adminAuth.verifyIdToken(token);
  const isAdminClaim = decodedToken.admin === true;

  const userSnap = await adminDb.collection("users").doc(decodedToken.uid).get();
  const profile = userSnap.exists ? userSnap.data() : undefined;

  let role: UserRole = "customer";
  if (isAdminClaim) {
    role = "admin";
  } else if (profile?.role === "dealer") {
    role = "dealer";
  } else if (profile?.role === "customer") {
    role = "customer";
  }

  const dealerStatus: DealerStatus =
    profile?.dealerStatus === "pending" ||
    profile?.dealerStatus === "approved" ||
    profile?.dealerStatus === "rejected"
      ? profile.dealerStatus
      : null;

  return {
    uid: decodedToken.uid,
    email: decodedToken.email || profile?.email,
    isAdmin: isAdminClaim,
    role,
    dealerStatus,
    name: profile?.name,
    phone: profile?.phone,
  };
}

export function canSeeWholesalePrice(user?: AuthenticatedUser): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return user.role === "dealer" && user.dealerStatus === "approved";
}

export async function verifyFirebaseToken(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return sendError(res, "Authentication token is required", 401, "AUTH_REQUIRED");
    }

    const token = authorization.slice(7).trim();
    if (!token) {
      return sendError(res, "Authentication token is required", 401, "AUTH_REQUIRED");
    }

    req.user = await resolveUserContext(token);
    return next();
  } catch (error) {
    console.error("Firebase authentication error:", error instanceof Error ? error.message : error);
    return sendError(res, "Invalid or expired authentication token", 401, "AUTH_INVALID");
  }
}

export async function optionalVerifyFirebaseToken(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authorization = req.headers.authorization;
    if (!authorization || !authorization.startsWith("Bearer ")) {
      return next();
    }

    const token = authorization.slice(7).trim();
    if (!token) {
      return next();
    }

    req.user = await resolveUserContext(token);
    return next();
  } catch {
    // Proceed unauthenticated for optional public reads (wholesale prices remain hidden)
    return next();
  }
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    return sendError(res, "Authentication token is required", 401, "AUTH_REQUIRED");
  }

  if (!req.user.isAdmin) {
    return sendError(res, "Admin access is required", 403, "ADMIN_REQUIRED");
  }

  return next();
}

export function requireApprovedDealer(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    return sendError(res, "Authentication token is required", 401, "AUTH_REQUIRED");
  }

  if (req.user.isAdmin) {
    return next();
  }

  if (req.user.role !== "dealer" || req.user.dealerStatus !== "approved") {
    return sendError(
      res,
      "Approved dealer account is required for wholesale access",
      403,
      "DEALER_NOT_APPROVED"
    );
  }

  return next();
}
