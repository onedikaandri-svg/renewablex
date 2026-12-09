import { buildEngineForwardHeaders, buildUpstreamEngineUrl } from "@/lib/engine-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function proxyToEngine(
  req: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const url = new URL(req.url);
  const upstreamUrl = buildUpstreamEngineUrl(path, url.search);
  if (!upstreamUrl) {
    return Response.json(
      {
        detail: [
          {
            type: "value_error",
            code: "invalid_engine_proxy_path",
            loc: ["path"],
            msg: "Invalid calculation engine path.",
          },
        ],
      },
      { status: 400 },
    );
  }

  const method = req.method.toUpperCase();
  const headers = buildEngineForwardHeaders(req.headers);
  const body = method === "GET" || method === "HEAD" ? undefined : await req.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      cache: "no-store",
    });
  } catch {
    return Response.json(
      {
        detail: [
          {
            type: "value_error",
            code: "engine_unreachable",
            loc: ["upstream"],
            msg: "Cannot reach calculation engine upstream.",
          },
        ],
      },
      { status: 502 },
    );
  }

  const respHeaders = new Headers();
  for (const key of ["content-type", "content-disposition", "retry-after"]) {
    const val = upstream.headers.get(key);
    if (val) respHeaders.set(key, val);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  return proxyToEngine(req, context);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  return proxyToEngine(req, context);
}
