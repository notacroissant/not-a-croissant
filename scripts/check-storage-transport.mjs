/** Regression coverage for the pinned teeny-request stream bridge patch.
 * Uses the real Storage client and a loopback server: no credentials or buckets.
 * Run in plain Node so MaxListenersExceededWarning cannot be hidden by a runner.
 */
import assert from "node:assert/strict";
import { getMaxListeners } from "node:events";
import http from "node:http";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Storage, CRC32C } from "@google-cloud/storage";
import { teenyRequest } from "teeny-request";

// Small responses do not reproduce the overlapping pipeline warning.
const bytes = Buffer.alloc(2_369_405, 0x5a);
const crc = new CRC32C();
crc.update(bytes);
const headers = {
  "content-length": bytes.length,
  "x-goog-hash": `crc32c=${crc.toString()}`,
  "x-goog-stored-content-encoding": "identity",
};

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const storage = new Storage({
    projectId: "demo-nac-transport",
    apiEndpoint: endpoint,
    retryOptions: { autoRetry: false },
  });
  try {
    await run(storage.bucket("fixture").file("backup.json"), endpoint);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("concurrent backup-sized downloads keep CRC checks and the default listener limit", { timeout: 10_000 }, async () => {
  const warnings = [];
  const record = (warning) => warnings.push(warning);
  process.on("warning", record);
  try {
    await withServer((_request, response) => {
      response.writeHead(200, headers);
      response.end(bytes);
    }, async (file) => {
      // Recovery exports use concurrency four; repeat to catch retained listeners.
      for (let batch = 0; batch < 3; batch++) {
        await Promise.all(Array.from({ length: 4 }, async () => {
          const stream = file.createReadStream();
          assert.equal(getMaxListeners(stream), 10);
          const chunks = [];
          for await (const chunk of stream) chunks.push(chunk);
          assert.deepEqual(Buffer.concat(chunks), bytes);
        }));
      }
    });
    await nextTurn();
    assert.deepEqual(warnings.filter((warning) => warning.name === "MaxListenersExceededWarning"), []);
  } finally {
    process.off("warning", record);
  }
});

test("a corrupted backup fails CRC32C validation", { timeout: 10_000 }, async () => {
  const corrupted = Buffer.from(bytes);
  corrupted[corrupted.length - 1] ^= 1;
  await withServer((_request, response) => {
    response.writeHead(200, headers);
    response.end(corrupted);
  }, async (file) => {
    await assert.rejects(file.download(), { code: "CONTENT_DOWNLOAD_MISMATCH" });
  });
});

test("an HTTP failure reaches the backup caller", { timeout: 10_000 }, async () => {
  await withServer((_request, response) => {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { code: 503, message: "fixture unavailable" } }));
  }, async (file) => {
    await assert.rejects(file.download(), { code: 503 });
  });
});

test("a truncated HTTP response rejects instead of returning a partial backup", { timeout: 10_000 }, async () => {
  await withServer((_request, response) => {
    response.writeHead(200, headers);
    response.write(bytes.subarray(0, 128_000), () => response.destroy());
  }, async (file) => {
    await assert.rejects(file.download(), /aborted|premature|reset|closed/i);
  });
});

test("cancelling a download closes the upstream response", { timeout: 10_000 }, async () => {
  let closed;
  const upstreamClosed = new Promise((resolve) => { closed = resolve; });
  await withServer((_request, response) => {
    response.once("close", closed);
    response.writeHead(200, headers);
    response.write(bytes.subarray(0, 128_000));
  }, async (file) => {
    const stream = file.createReadStream();
    await new Promise((resolve, reject) => {
      stream.once("error", reject);
      stream.once("close", resolve);
      stream.once("data", () => stream.destroy());
    });
    await upstreamClosed;
  });
});

test("cancellation before response headers does not resurrect the request stream", { timeout: 10_000 }, async () => {
  let closed;
  const upstreamClosed = new Promise((resolve) => { closed = resolve; });
  await withServer((_request, response) => {
    response.once("close", closed);
    response.writeHead(200, headers);
    response.write(bytes.subarray(0, 128_000));
  }, async (_file, endpoint) => {
    const stream = teenyRequest({ uri: endpoint });
    let responses = 0;
    stream.on("response", () => responses++);
    stream.destroy();
    await upstreamClosed;
    assert.equal(stream.destroyed, true);
    assert.equal(responses, 0);
  });
});

test("connection failure before headers destroys the stream with an error", { timeout: 10_000 }, async () => {
  await withServer((request) => request.socket.destroy(), async (file) => {
    await assert.rejects(file.download(), /reset|hang up/i);
  });
});
