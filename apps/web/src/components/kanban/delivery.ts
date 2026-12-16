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
export function evaluateDelivery(job: Delivery, runs: readonly Run[]): Delivery {
  const relevant = runs
    .filter(
      (r) =>
        r.head_sha === job.sha &&
        r.head_branch === job.branch &&
        !r.event.startsWith("pull_request"),
    )
    .sort((a, b) => b.id - a.id);
  for (const stage of ["ci", "deploy"] as const) {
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
        workflow: current.workflow,
        runUrl: current.run?.html_url ?? "",
        phase:
          stage === "ci" ? (failed ? "ci" : "checking") : failed ? "deployFailed" : "deploying",
      };
  }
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
echo T3_ACTIONS_BEGIN
printf '%s' "$runs" | base64
echo T3_ACTIONS_END
`;
