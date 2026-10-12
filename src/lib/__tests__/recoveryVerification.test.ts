import { describe, expect, it } from "vitest";
import { assertRecoveryEnvironment } from "../../../scripts/recovery-verification.mjs";
describe("isolated account restore guard", () => {
  it("rejects non-local Auth targets and any production credential", () => {
    expect(() => assertRecoveryEnvironment({})).toThrow();
    expect(() => assertRecoveryEnvironment({ FIREBASE_AUTH_EMULATOR_HOST: "example.com:9097" })).toThrow();
    expect(() => assertRecoveryEnvironment({ FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9097", FIREBASE_SERVICE_ACCOUNT: "synthetic" })).toThrow();
    expect(() => assertRecoveryEnvironment({ FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9097", HTTPS_PROXY: "synthetic" })).toThrow();
  });
});
