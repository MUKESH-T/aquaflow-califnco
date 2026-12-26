import { auth } from "../config/firebase";

const RAW_ENV_API_URL = import.meta.env.VITE_API_URL;
const isLocalhost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1");

// Only fall back to localhost:5000 when running the admin panel locally.
// On deployed hosts (e.g., Vercel), require VITE_API_URL or fall back directly to Firestore.
const RESOLVED_API_URL =
  typeof RAW_ENV_API_URL === "string" && RAW_ENV_API_URL.trim()
    ? RAW_ENV_API_URL.trim()
    : isLocalhost
    ? "http://localhost:5000"
    : "";

export const API_URL = RESOLVED_API_URL.replace(/\/+$/, "");

export function isApiConfigured(): boolean {
  return Boolean(API_URL);
}

export function isApiUnreachableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("api url is not configured") ||
    err.name === "AbortError"
  );
}

export async function adminRequest<T>(
  endpoint: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  if (!API_URL) {
    throw new Error("Backend API URL is not configured.");
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error("Please sign in as an admin.");
  }

  const token = await user.getIdToken();
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 8000
  );

  try {
    const response = await fetch(`${API_URL}${endpoint}`, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      data?: T;
    };

    if (!response.ok || payload.success === false) {
      throw new Error(payload.message || `Request failed (${response.status})`);
    }

    return payload.data as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function formatCurrency(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN")}`;
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function optimizeCloudinaryUrl(url: string, width: number = 160): string {
  if (!url) return "";
  const marker = "/image/upload/";
  const idx = url.indexOf(marker);
  if (url.includes("res.cloudinary.com") && idx !== -1) {
    const after = url.slice(idx + marker.length);
    if (!after.startsWith("f_") && !after.startsWith("q_") && !after.startsWith("w_")) {
      return `${url.slice(0, idx + marker.length)}f_auto,q_auto,w_${width},c_limit/${after}`;
    }
  }
  return url;
}
