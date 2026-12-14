// Server-side client for the Django API. The browser never calls Django directly.

const DJANGO_API_URL = process.env.DJANGO_API_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The first readable message in Django's error, which may be grouped by field. */
function firstMessage(detail: unknown): string | undefined {
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") return Object.values(detail).map(firstMessage).find(Boolean);
}

async function request<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData; // Fetch sets the content type itself, with the part boundary
  const res = await fetch(`${DJANGO_API_URL}${path}`, {
    method,
    headers: {
      ...(body === undefined || isForm ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined || isForm ? body : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.error?.detail;
    throw new ApiError(res.status, firstMessage(detail) ?? `API error ${res.status} on ${path}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const apiGet = <T>(path: string, token?: string) => request<T>("GET", path, token);
export const apiPost = <T>(path: string, body: unknown, token?: string) => request<T>("POST", path, token, body);
export const apiPut = <T>(path: string, body: unknown, token?: string) => request<T>("PUT", path, token, body);
export const apiPatch = <T>(path: string, body: unknown, token?: string) => request<T>("PATCH", path, token, body);
export const apiDelete = (path: string, token?: string, body?: unknown) => request<void>("DELETE", path, token, body);

/** For downloads: returns the response itself, so the file can be passed on. */
export const fetchFile = (path: string, token: string) =>
  fetch(`${DJANGO_API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
