import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRelease, latestMainRun, requireSuccessfulJobs } from "./check-release.mjs";

const sha = "a".repeat(40), other = "b".repeat(40);
const success = { id: 1, run_attempt: 1, head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success" };
const job = (name) => ({ name, head_sha: sha, status: "completed", conclusion: "success" });

test("a newer failed or pending run cannot reuse an older passing run", () => {
  for (const change of [{ conclusion: "failure" }, { status: "in_progress", conclusion: null }, { conclusion: "cancelled" }]) {
    assert.throws(() => latestMainRun([success, { ...success, id: 2, ...change }], sha));
  }
});
test("a PR run, another branch or another commit never qualifies", () => {
  for (const change of [{ event: "pull_request" }, { head_branch: "feature" }, { head_sha: other }]) {
    assert.throws(() => latestMainRun([{ ...success, ...change }], sha));
  }
});
test("missing, skipped and wrong-SHA integration jobs block release", () => {
  assert.throws(() => requireSuccessfulJobs([], ["integration"], sha));
  for (const change of [{ conclusion: "skipped" }, { head_sha: other }, { status: "queued" }]) {
    assert.throws(() => requireSuccessfulJobs([{ ...job("integration"), ...change }], ["integration"], sha));
  }
});
function fixture(moveMain = false) {
  let branchReads = 0;
  return path => {
    if (path === "branches/main") return { commit: { sha: moveMain && ++branchReads > 1 ? other : sha } };
    if (path.includes("/workflows/")) return { workflow_runs: [success] };
    if (path.includes("/attempts/1/jobs")) return { jobs: [job("build-and-test"), job("reservation-integration"), job("packaging")] };
    throw new Error(`Unexpected request ${path}`);
  };
}
test("all required workflows and jobs for current main allow a candidate", () => {
  assert.equal(checkRelease(sha, fixture()).length, 2);
});
test("main changing while checks are read invalidates the candidate", () => {
  assert.throws(() => checkRelease(sha, fixture(true)), /current main/);
});
test("short SHAs and an inaccessible API fail closed", () => {
  assert.throws(() => checkRelease("aaaaaaa", fixture()), /40-character/);
  assert.throws(() => checkRelease(sha, () => { throw new Error("unavailable"); }));
});
