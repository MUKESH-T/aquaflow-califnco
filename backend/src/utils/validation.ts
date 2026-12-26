import { SavedAddress } from "../types";

export function isNonEmptyString(value: unknown, minLength: number = 1, maxLength: number = 500): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= minLength &&
    value.trim().length <= maxLength
  );
}

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidPhone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

export function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function isValidQuantity(value: unknown, max: number = 100): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

export function slugifyId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function formatDeliveryAddress(input: unknown): string | null {
  if (typeof input === "string") {
    const trimmed = input.trim();
    return trimmed.length >= 10 && trimmed.length <= 500 ? trimmed : null;
  }

  if (typeof input === "object" && input !== null) {
    const addr = input as SavedAddress;
    const parts = [
      addr.fullName?.trim(),
      addr.addressLine?.trim(),
      addr.city?.trim(),
      addr.state?.trim(),
      addr.pincode?.trim(),
      addr.phone ? `Phone: ${addr.phone.trim()}` : undefined,
    ].filter((part): part is string => Boolean(part && part.length > 0));

    if (parts.length < 2) return null;
    const joined = parts.join(", ");
    return joined.length >= 10 && joined.length <= 500 ? joined : null;
  }

  return null;
}

export function sanitizeImageDataUri(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) return null;
  // Limit decoded image payload to ~5 MB
  const base64Length = match[2].replace(/\s/g, "").length;
  const approxBytes = Math.floor((base64Length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > 5 * 1024 * 1024) return null;
  return trimmed;
}

export const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  payment_pending: ["confirmed", "payment_failed", "cancelled"],
  confirmed: ["processing", "shipped", "cancelled"],
  processing: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  payment_failed: ["cancelled"],
};
