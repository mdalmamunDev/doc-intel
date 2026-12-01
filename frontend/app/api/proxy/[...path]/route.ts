import { NextRequest, NextResponse } from "next/server";

/**
 * Backend-for-frontend proxy. The browser only ever talks to this same-origin
 * route; the real backend API key lives in server-only env vars (API_BASE_URL,
 * API_KEY — no NEXT_PUBLIC_ prefix) and is attached here, so it is never sent
 * to or readable by the client. All /api/documents, /api/jobs, /api/search
 * calls from the UI go through this file.
 */
const API_BASE_URL = process.env.API_BASE_URL ?? "http://localhost:4000";
const API_KEY = process.env.API_KEY ?? "change-me-dev-api-key";

async function proxy(req: NextRequest, path: string[]): Promise<NextResponse> {
  const targetUrl = `${API_BASE_URL}/api/${path.join("/")}${req.nextUrl.search}`;

  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.set("x-api-key", API_KEY);

  const hasBody = !["GET", "HEAD"].includes(req.method);

  const response = await fetch(targetUrl, {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    // Required by undici when streaming a request body through fetch.
    duplex: hasBody ? "half" : undefined,
  } as RequestInit);

  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");

  return new NextResponse(response.body, { status: response.status, headers: responseHeaders });
}

interface RouteContext {
  params: { path: string[] };
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  return proxy(req, params.path);
}
export async function POST(req: NextRequest, { params }: RouteContext) {
  return proxy(req, params.path);
}
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  return proxy(req, params.path);
}
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  return proxy(req, params.path);
}
