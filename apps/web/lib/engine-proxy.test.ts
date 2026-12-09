import { describe, expect, it } from "vitest";
import { buildEngineForwardHeaders, buildUpstreamEngineUrl } from "./engine-proxy";

describe("engine-proxy helpers", () => {
  it("allows valid v1 engine paths and preserves query string", () => {
    expect(
      buildUpstreamEngineUrl(["v1", "hybrid", "simulate"], "", "http://127.0.0.1:8000"),
    ).toBe("http://127.0.0.1:8000/v1/hybrid/simulate");

    expect(
      buildUpstreamEngineUrl(
        ["v1", "hybrid", "audit", "export"],
        "?format=xlsx",
        "https://engine.example.com/",
      ),
    ).toBe("https://engine.example.com/v1/hybrid/audit/export?format=xlsx");
  });

  it("rejects non-v1 paths and traversal attempts", () => {
    expect(buildUpstreamEngineUrl([], "", "http://127.0.0.1:8000")).toBeNull();
    expect(buildUpstreamEngineUrl(["health"], "", "http://127.0.0.1:8000")).toBeNull();
    expect(buildUpstreamEngineUrl(["v1", "..", "admin"], "", "http://127.0.0.1:8000")).toBeNull();
    expect(buildUpstreamEngineUrl(["v1", "hybrid", "a\\b"], "", "http://127.0.0.1:8000")).toBeNull();
  });

  it("forwards content-type and injects x-engine-secret server-side", () => {
    const incoming = new Headers({
      "content-type": "multipart/form-data; boundary=----abc",
      "x-forwarded-for": "203.0.113.10",
      cookie: "session=should-not-forward",
    });

    const out = buildEngineForwardHeaders(incoming, "my-secret-key");
    expect(out.get("content-type")).toBe("multipart/form-data; boundary=----abc");
    expect(out.get("x-forwarded-for")).toBe("203.0.113.10");
    expect(out.get("x-engine-secret")).toBe("my-secret-key");
    expect(out.get("cookie")).toBeNull();
  });
});
