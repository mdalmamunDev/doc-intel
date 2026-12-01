import "server-only";

/**
 * For Server Components only (runs on the Next.js server, never shipped to
 * the browser) — calls the backend directly with the real API key. Client
 * Components must go through lib/api.ts + the /api/proxy route instead,
 * since the browser can never be trusted with this key.
 */
const API_BASE_URL = process.env.API_BASE_URL ?? "http://localhost:4000";
const API_KEY = process.env.API_KEY ?? "change-me-dev-api-key";

export async function serverGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/api${path}`, {
    headers: { "x-api-key": API_KEY },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Backend request failed: ${res.status}`);
  return res.json() as Promise<T>;
}
