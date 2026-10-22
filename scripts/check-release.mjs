/** Read-only release gate. Requires an authenticated GitHub CLI (gh auth login).
 * This command never promotes a deployment or reads production credentials.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const REPOSITORY = "notacroissant/not-a-croissant";
export const REQUIRED_WORKFLOWS = {
  "ci.yml": ["build-and-test", "reservation-integration"],
  "packaging-tests.yml": ["packaging"],
};

export function latestMainRun(runs, sha) {
  const matching = runs.filter(run => run.head_sha === sha && run.head_branch === "main" && run.event === "push");
  const latest = matching.sort((a, b) => b.id - a.id)[0];
  if (!latest || latest.status !== "completed" || latest.conclusion !== "success") {
    throw new Error("The latest main workflow for this SHA is missing, pending or unsuccessful.");
  }
  return latest;
}

export function requireSuccessfulJobs(jobs, names, sha) {
  for (const name of names) {
    const job = jobs.find(candidate => candidate.name === name);
    if (!job || job.head_sha !== sha || job.status !== "completed" || job.conclusion !== "success") {
      throw new Error(`Required job ${name} did not succeed for this SHA.`);
    }
  }
}

function github(path) {
  try {
    return JSON.parse(execFileSync("gh", ["api", `repos/${REPOSITORY}/${path}`], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000,
    }));
  } catch {
    throw new Error("Cannot verify GitHub. Check gh authentication and repository access; release remains blocked.");
  }
}

export function checkRelease(sha, read = github) {
  if (!/^[a-f0-9]{40}$/.test(sha || "")) throw new Error("Provide the complete 40-character commit SHA.");
  const assertMain = () => {
    if (read("branches/main").commit.sha !== sha) throw new Error("The candidate is not the current main commit.");
  };
  assertMain();
  const checked = [];
  for (const [workflow, names] of Object.entries(REQUIRED_WORKFLOWS)) {
    const runs = read(`actions/workflows/${workflow}/runs?head_sha=${sha}&branch=main&event=push&per_page=100`).workflow_runs;
    const run = latestMainRun(runs, sha);
    const jobs = read(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`).jobs;
    requireSuccessfulJobs(jobs, names, sha);
    checked.push({ workflow, runId: run.id, attempt: run.run_attempt, sha });
  }
  // A change landing while checks were read must not be silently promoted.
  assertMain();
  return checked;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const sha = process.argv[2];
    console.log(JSON.stringify({ ready: true, repository: REPOSITORY, sha, workflows: checkRelease(sha) }, null, 2));
    console.log("Verify the READY production deployment has this SHA and project not-a-croissant-app before promoting. Keep automatic domain assignment disabled.");
  } catch (error) {
    console.error(`RELEASE BLOCKED: ${error.message}`);
    process.exitCode = 1;
  }
}
