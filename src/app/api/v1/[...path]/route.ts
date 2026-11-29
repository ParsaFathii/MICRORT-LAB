/**
 * MicroRT-Lab — Next.js API proxy for the Python analysis layer.
 *
 * The browser calls relative URLs under /api/v1/… only. This catch-all
 * handler forwards each request server-side to the FastAPI service on
 * 127.0.0.1:3031 and streams the response back, so the workstation works
 * no matter which host it is opened on.
 */

import { NextRequest } from "next/server";

const UPSTREAM =
  process.env.MICRORT_API_UPSTREAM ?? "http://127.0.0.1:3031";

/** Hop-by-hop / transport headers that must not be forwarded verbatim. */
const STRIP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "accept-encoding",
]);

/** Response headers worth preserving on top of content-type. */
const KEEP_RESPONSE_HEADERS = new Set([
  "content-type",
  "content-disposition",
]);

async function proxy(req: NextRequest, segments: string[]): Promise<Response> {
  const incoming = new URL(req.url);
  const path = segments.map((s) => encodeURIComponent(s)).join("/");
  const target = new URL(`${UPSTREAM}/api/v1/${path}`);

  // Preserve the query string as-is.
  incoming.searchParams.forEach((value, key) => {
    target.searchParams.set(key, value);
  });

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!STRIP_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("accept-encoding", "identity"); // no upstream compression → no re-decode

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? await req.text() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return Response.json(
      {
        error:
          "analysis service unreachable — start it with services/api/run-dev.sh (port 3031)",
      },
      { status: 502 },
    );
  }

  const payload = await upstream.arrayBuffer();
  const outHeaders = new Headers({ "cache-control": "no-store" });
  upstream.headers.forEach((value, key) => {
    if (KEEP_RESPONSE_HEADERS.has(key.toLowerCase())) {
      outHeaders.set(key, value);
    }
  });
  return new Response(payload, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export async function DELETE(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export const dynamic = "force-dynamic";
