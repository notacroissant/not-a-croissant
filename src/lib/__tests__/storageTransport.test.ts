import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { GaxiosOptions, GaxiosResponse } from "gaxios";

// Exercise the HTTP transport actually resolved by Firebase Storage. Its older
// gaxios release needs the scoped uuid security override in package.json.
const require = createRequire(import.meta.url);
const storageRequire = createRequire(require.resolve("@google-cloud/storage"));
const { Gaxios } = storageRequire("gaxios") as typeof import("gaxios");

describe("Firebase Storage transport compatibility", () => {
  it("creates a valid multipart request with the patched UUID dependency", async () => {
    let contentType = "";
    let body = "";
    const client = new Gaxios();
    await client.request({
      url: "https://storage.example.invalid/upload",
      method: "POST",
      multipart: [
        { headers: { "Content-Type": "application/json" }, content: '{"name":"backup.json"}' },
        { headers: { "Content-Type": "application/json" }, content: '{"orders":[]}' },
      ],
      // Capture the prepared upload without contacting Google or using credentials.
      adapter: async <T>(options: GaxiosOptions): Promise<GaxiosResponse<T>> => {
        contentType = String(options.headers?.["Content-Type"]);
        for await (const chunk of options.body as AsyncIterable<Uint8Array | string>) {
          body += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
        }
        return { data: {} as T, status: 200, statusText: "OK", headers: {}, config: options, request: { responseURL: String(options.url) } };
      },
    });
    const boundary = contentType.match(/^multipart\/related; boundary=([0-9a-f-]+)$/)?.[1];
    expect(boundary).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body).toContain(`--${boundary}`);
    expect(body).toContain('{"name":"backup.json"}');
    expect(body).toContain('{"orders":[]}');
    expect(body.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
  });
});
