import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("Firebase Admin in the serverless CommonJS runtime", () => {
  it("loads auth and resolves a signing key without require(ESM) support", () => {
    // Reproduce the Vercel runtime failure independently of Vitest's ESM loader.
    const output = execFileSync(process.execPath, ["--no-experimental-require-module", "-e", `
      const assert = require('node:assert/strict');
      const { createRequire } = require('node:module');
      const { generateKeyPairSync, sign, verify } = require('node:crypto');
      assert.equal(typeof require('firebase-admin/auth').getAuth, 'function');
      const adminRequire = createRequire(require.resolve('firebase-admin/auth'));
      const jwks = adminRequire('jwks-rsa');
      const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
      const client = new jwks.JwksClient({
        jwksUri: 'https://keys.example.invalid',
        getKeysInterceptor: async () => [jwk],
      });
      (async () => {
        const key = await client.getSigningKey('test-key');
        const payload = Buffer.from('local compatibility test');
        const signature = sign('RSA-SHA256', payload, privateKey);
        assert.equal(verify('RSA-SHA256', payload, key.getPublicKey(), signature), true);
        assert.equal(verify('RSA-SHA256', Buffer.from('tampered'), key.getPublicKey(), signature), false);
        console.log('ok');
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `], { encoding: "utf8", timeout: 10000 });
    expect(output.trim()).toBe("ok");
  });
});
