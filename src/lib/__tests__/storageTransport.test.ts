import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { GaxiosOptionsPrepared, GaxiosResponse } from "gaxios";

// Exercise the HTTP transport actually resolved by Firebase Storage, including
// multipart boundaries after dependency updates. No network or credentials.
const require = createRequire(import.meta.url);
const storageRequire = createRequire(require.resolve("@google-cloud/storage"));
const { Gaxios } = storageRequire("gaxios") as typeof import("gaxios");

describe("Firebase Storage transport compatibility", () => {
  it("creates a valid multipart request with a UUID boundary", async () => {
    let contentType = "";
    let body = "";
    const client = new Gaxios();
    await client.request({
      url: "https://storage.example.invalid/upload",
      method: "POST",
      multipart: [
        { headers: new Headers({ "Content-Type": "application/json" }), content: '{"name":"backup.json"}' },
        { headers: new Headers({ "Content-Type": "application/json" }), content: '{"orders":[]}' },
      ],
      // Capture the prepared upload without contacting Google or using credentials.
      adapter: async <T>(options: GaxiosOptionsPrepared): Promise<GaxiosResponse<T>> => {
        contentType = String(options.headers.get("Content-Type"));
        for await (const chunk of options.body as unknown as AsyncIterable<Uint8Array | string>) {
          body += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
        }
        return Object.assign(new Response("{}", { status: 200 }), { data: {} as T, config: options });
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
