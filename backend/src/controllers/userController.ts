import { Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../config/firebase";
import { AuthRequest } from "../middleware/authMiddleware";
import { sendError, sendSuccess, serializeTimestamp } from "../utils/apiResponse";
import { isNonEmptyString, isValidPhone } from "../utils/validation";
import { SavedAddress } from "../types";

export async function getMyProfile(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "Authentication required", 401);
    }

    const userSnap = await adminDb.collection("users").doc(uid).get();
    if (!userSnap.exists) {
      return sendError(res, "User profile not found", 404);
    }

    const data = userSnap.data()!;
    return sendSuccess(res, {
      user: {
        uid: userSnap.id,
        name: data.name ?? "",
        email: data.email ?? req.user?.email ?? "",
        phone: data.phone ?? "",
        role: req.user?.isAdmin ? "admin" : data.role ?? "customer",
        dealerStatus: data.dealerStatus ?? null,
        isAdmin: req.user?.isAdmin === true,
        address: data.address ?? null,
        createdAt: serializeTimestamp(data.createdAt),
        updatedAt: serializeTimestamp(data.updatedAt),
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);
    return sendError(res, "Unable to load user profile", 500);
  }
}

export async function updateMyProfile(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "Authentication required", 401);
    }

    const { name, phone, address } = req.body ?? {};
    const updates: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (name !== undefined) {
      if (!isNonEmptyString(name, 2, 100)) {
        return sendError(res, "Name must be between 2 and 100 characters", 400);
      }
      updates.name = name.trim();
    }

    if (phone !== undefined) {
      if (!isValidPhone(phone)) {
        return sendError(res, "Please provide a valid phone number", 400);
      }
      updates.phone = phone.trim();
    }

    if (address !== undefined) {
      if (address === null) {
        updates.address = null;
      } else if (typeof address === "object") {
        const raw = address as SavedAddress;
        const cleanAddress: SavedAddress = {
          fullName: typeof raw.fullName === "string" ? raw.fullName.trim().slice(0, 100) : "",
          phone: typeof raw.phone === "string" ? raw.phone.trim().slice(0, 20) : "",
          addressLine: typeof raw.addressLine === "string" ? raw.addressLine.trim().slice(0, 250) : "",
          city: typeof raw.city === "string" ? raw.city.trim().slice(0, 80) : "",
          state: typeof raw.state === "string" ? raw.state.trim().slice(0, 80) : "",
          pincode: typeof raw.pincode === "string" ? raw.pincode.trim().slice(0, 12) : "",
        };
        updates.address = cleanAddress;
      } else {
        return sendError(res, "Invalid address format", 400);
      }
    }

    // Role and dealerStatus can NEVER be modified by this endpoint.
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return sendError(res, "User profile not found", 404);
    }

    await userRef.update(updates);
    const updatedSnap = await userRef.get();
    const updated = updatedSnap.data()!;

    return sendSuccess(
      res,
      {
        user: {
          uid: updatedSnap.id,
          name: updated.name ?? "",
          email: updated.email ?? "",
          phone: updated.phone ?? "",
          role: req.user?.isAdmin ? "admin" : updated.role ?? "customer",
          dealerStatus: updated.dealerStatus ?? null,
          isAdmin: req.user?.isAdmin === true,
          address: updated.address ?? null,
          updatedAt: serializeTimestamp(updated.updatedAt),
        },
      },
      "Profile updated successfully"
    );
  } catch (error) {
    console.error("Update profile error:", error);
    return sendError(res, "Unable to update profile", 500);
  }
}

export async function submitDealerApplication(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "Authentication required", 401);
    }

    const { businessName, businessAddress, gstNumber, phone } = req.body ?? {};
    if (!isNonEmptyString(businessName, 2, 120)) {
      return sendError(res, "Business name is required", 400);
    }
    if (!isNonEmptyString(businessAddress, 10, 300)) {
      return sendError(res, "Complete business address is required", 400);
    }

    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return sendError(res, "User profile not found", 404);
    }

    const user = userSnap.data()!;
    if (req.user?.isAdmin) {
      return sendError(res, "Admin accounts cannot submit dealer applications", 400);
    }
    if (user.role === "dealer" && user.dealerStatus === "approved") {
      return sendError(res, "Your dealer account is already approved", 409);
    }
    if (user.role === "dealer" && user.dealerStatus === "pending") {
      return sendError(res, "Your dealer application is already under review", 409);
    }

    const cleanPhone =
      phone !== undefined && isValidPhone(phone) ? phone.trim() : user.phone || "";

    const appRef = adminDb.collection("dealerApplications").doc(uid);
    const batch = adminDb.batch();

    batch.set(appRef, {
      userId: uid,
      ownerName: user.name || "",
      email: user.email || req.user?.email || "",
      phone: cleanPhone,
      businessName: businessName.trim(),
      businessAddress: businessAddress.trim(),
      gstNumber: typeof gstNumber === "string" ? gstNumber.trim().toUpperCase().slice(0, 20) : "",
      status: "pending",
      reviewNote: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.update(userRef, {
      role: "dealer",
      dealerStatus: "pending",
      phone: cleanPhone,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    return sendSuccess(
      res,
      { status: "pending", userId: uid },
      "Dealer application submitted for admin review",
      201
    );
  } catch (error) {
    console.error("Submit dealer application error:", error);
    return sendError(res, "Unable to submit dealer application", 500);
  }
}

export async function getDealerStatus(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "Authentication required", 401);
    }

    const [userSnap, appSnap] = await Promise.all([
      adminDb.collection("users").doc(uid).get(),
      adminDb.collection("dealerApplications").doc(uid).get(),
    ]);

    if (!userSnap.exists) {
      return sendError(res, "User profile not found", 404);
    }

    const user = userSnap.data()!;
    const app = appSnap.exists ? appSnap.data() : null;

    return sendSuccess(res, {
      role: user.role ?? "customer",
      dealerStatus: user.dealerStatus ?? null,
      application: app
        ? {
            id: appSnap.id,
            businessName: app.businessName ?? "",
            businessAddress: app.businessAddress ?? "",
            gstNumber: app.gstNumber ?? "",
            status: app.status ?? "pending",
            reviewNote: app.reviewNote ?? "",
            createdAt: serializeTimestamp(app.createdAt),
            reviewedAt: serializeTimestamp(app.reviewedAt),
          }
        : null,
    });
  } catch (error) {
    console.error("Get dealer status error:", error);
    return sendError(res, "Unable to load dealer status", 500);
  }
}
