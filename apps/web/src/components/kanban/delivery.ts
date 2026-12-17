import * as Schema from "effect/Schema";

export const deliverySchema = Schema.Struct({
  sha: Schema.String,
  branch: Schema.String,
  ci: Schema.String,
  deploy: Schema.String,
  phase: Schema.Literals(["checking", "ci", "deploying", "deployFailed", "done"]),
  workflow: Schema.String,
  runUrl: Schema.String,
  unavailable: Schema.Boolean,
  checks: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        status: Schema.String,
        url: Schema.String,
      }),
    ),
  ),
  started: Schema.optional(Schema.Number),
  coolify: Schema.optional(Schema.Boolean),
  provider: Schema.optional(Schema.Literals(["actions", "coolify"])),
  unmatched: Schema.optional(Schema.Boolean),
});
export type Delivery = typeof deliverySchema.Type;
const runSchema = Schema.Struct({
  id: Schema.Number,
  head_sha: Schema.String,
  head_branch: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  path: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  html_url: Schema.String,
  event: Schema.String,
});
export type Run = typeof runSchema.Type;
const parseRuns = Schema.decodeSync(Schema.fromJsonString(Schema.Array(runSchema)));
export function decodeRuns(encoded: string) {
  return parseRuns(
    new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))),
  );
}
function names(value: string) {
  return [
    ...new Set(
      value
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}
export function startDelivery(
  sha: string,
  branch: string,
  ci = "",
  deploy = "",
): Delivery | undefined {
  const first = names(ci)[0] ?? names(deploy)[0];
  if (!first) return undefined;
  return {
    sha,
    branch,
    ci,
    deploy,
    phase: names(ci).length ? "checking" : "deploying",
    workflow: first,
    runUrl: "",
    unavailable: false,
  };
}
export function evaluateDelivery(job: Delivery, runs: readonly Run[], now = Date.now()): Delivery {
  const relevant = runs
    .filter(
      (r) =>
        r.head_sha === job.sha &&
        r.head_branch === job.branch &&
        !r.event.startsWith("pull_request"),
    )
    .sort((a, b) => b.id - a.id);
  const latestChecks = new Map<string, Run>();
  for (const run of relevant) {
    if (!latestChecks.has(run.path)) latestChecks.set(run.path, run);
  }
  job = {
    ...job,
    checks: [...latestChecks.values()].map((run) => ({
      name: run.name ?? run.path,
      status: run.conclusion ?? run.status,
      url: run.html_url,
    })),
  };
  if (job.ci === "@auto") {
    const latest = new Map<string, Run>();
    for (const run of relevant) {
      if (run.event !== "push" && run.event !== "workflow_run") continue;
      if (!latest.has(run.path)) latest.set(run.path, run);
    }
    const checks = [...latest.values()];
    const failed = checks.find(
      (r) =>
        r.status === "completed" && !["success", "neutral", "skipped"].includes(r.conclusion ?? ""),
    );
    const current = failed ?? checks.find((r) => r.status !== "completed");
    if (current)
      return {
        ...job,
        provider: "actions",
        phase: failed ? "ci" : "checking",
        workflow: current.name ?? current.path,
        runUrl: current.html_url,
        unavailable: false,
      };
    if (!checks.length && now - (job.started ?? 0) < 90000)
      return {
        ...job,
        provider: "actions",
        phase: "checking",
        workflow: "GitHub Actions",
        runUrl: "",
        unavailable: false,
      };
  }
  for (const stage of ["ci", "deploy"] as const) {
    if (stage === "ci" && job.ci === "@auto") continue;
    const group = names(job[stage]).map((workflow) => ({
      workflow,
      run: relevant.find(
        (r) =>
          r.name === workflow || r.path === workflow || r.path === ".github/workflows/" + workflow,
      ),
    }));
    const failed = group.find(
      ({ run }) => run?.status === "completed" && run.conclusion !== "success",
    );
    const current = failed ?? group.find(({ run }) => run?.status !== "completed");
    if (current)
      return {
        ...job,
        unavailable: false,
        provider: "actions",
        workflow: current.workflow,
        runUrl: current.run?.html_url ?? "",
        phase:
          stage === "ci" ? (failed ? "ci" : "checking") : failed ? "deployFailed" : "deploying",
      };
  }
  if (job.coolify)
    return {
      ...job,
      provider: "coolify",
      phase: "deploying",
      workflow: "Coolify",
      runUrl: "",
      unavailable: false,
    };
  return { ...job, phase: "done", unavailable: false, workflow: "", runUrl: "" };
}

// Query the push remote explicitly. gh's default repository may be the upstream of a fork.
export const actionsCommand = "git -c 'alias.t3actions=!printenv KANBAN_ACTIONS | sh' t3actions";
export const actionsScript = String.raw`
set -eu
export GH_PROMPT_DISABLED=1 GH_HOST=github.com
url=$(git remote get-url --push origin)
case "$url" in
  https://github.com/*|ssh://git@github.com/*) repo=$(printf '%s' "$url" | cut -d/ -f4-) ;;
  git@github.com:*) repo=$(printf '%s' "$url" | cut -d: -f2-) ;;
  *) exit 1 ;;
esac
repo=$(printf '%s' "$repo" | sed 's/\.git$//')
printf '%s\n' "$repo" | grep -Eq '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' || exit 1
printf '%s\n' "$KANBAN_SHA" | grep -Eq '^[a-f0-9]{40,64}$' || exit 1
runs=$(gh api "repos/$repo/actions/runs?head_sha=$KANBAN_SHA&per_page=100" --jq '[.workflow_runs[] | {id,head_sha,head_branch,name,path,status,conclusion,html_url,event}]' 2>/dev/null)
echo "T3_REPO $repo"
echo T3_ACTIONS_BEGIN
printf '%s' "$runs" | base64
echo T3_ACTIONS_END
`;

export function applyDeployment(
  job: Delivery,
  result: { state: string; name: string; url: string },
): Delivery {
  const base = {
    ...job,
    provider: "coolify" as const,
    workflow: result.name || "Coolify",
    runUrl: result.url,
    unavailable: result.state === "unavailable",
    unmatched: result.state === "unmatched",
  };
  if (result.state === "success" || result.state === "unmatched") return { ...base, phase: "done" };
  if (result.state === "failed") return { ...base, phase: "deployFailed" };
  if (result.state === "unavailable" && job.provider === "coolify")
    return { ...job, unavailable: true };
  return { ...base, phase: "deploying" };
}
