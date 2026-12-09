export function resolveEngineBaseUrl(): string {
  return (
    process.env.ENGINE_API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://127.0.0.1:8000"
  ).replace(/\/$/, "");
}

export function buildUpstreamEngineUrl(
  pathSegments: string[],
  search: string,
  baseUrl: string = resolveEngineBaseUrl(),
): string | null {
  if (!Array.isArray(pathSegments) || pathSegments.length === 0) {
    return null;
  }
  if (pathSegments[0] !== "v1") {
    return null;
  }
  for (const seg of pathSegments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\")) {
      return null;
    }
  }
  const cleanBase = baseUrl.replace(/\/$/, "");
  const encodedPath = pathSegments.map((s) => encodeURIComponent(s)).join("/");
  return `${cleanBase}/${encodedPath}${search}`;
}

export function buildEngineForwardHeaders(
  incomingHeaders: Headers,
  secret: string | undefined = process.env.ENGINE_API_SECRET,
): Headers {
  const headers = new Headers();
  const contentType = incomingHeaders.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const accept = incomingHeaders.get("accept");
  if (accept) headers.set("accept", accept);
  const forwardedFor = incomingHeaders.get("x-forwarded-for");
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
  const trimmedSecret = (secret ?? "").trim();
  if (trimmedSecret) {
    headers.set("x-engine-secret", trimmedSecret);
  }
  return headers;
}
