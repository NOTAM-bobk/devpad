import { z } from "zod";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const notFound = (what: string): ApiError => new ApiError(404, `${what} not found. It may have been deleted.`);

/** Optional client-supplied id. Offline edits generate ids on the device and send them on sync. */
export const clientIdField = z
  .string()
  .trim()
  .min(6, "Use a valid id.")
  .max(80, "Use a valid id.")
  .regex(/^[A-Za-z0-9_-]+$/, "Use a valid id.")
  .optional();

export function isClientId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(value);
}

export async function parseJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Send JSON with the Content-Type application/json header.");
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw new ApiError(400, `Invalid input. ${path}${issue?.message ?? "Check the values and try again."}`);
  }
  return parsed.data;
}

/** Empty strings become null for optional date columns. */
export function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
