import { it, expect } from "vite-plus/test";
import { applyDeployment, evaluateDelivery, startDelivery, type Run } from "./delivery";
const job = startDelivery("abc", "main", "Build, test.yml", "deploy.yml")!;

const run = (name: string, conclusion: string | null = "success", id = 1): Run => ({
  id,
  head_sha: "abc",
  head_branch: "main",
  event: "push",
  html_url: "https://github.com/example/repo/actions/runs/" + id,
  name,
  path: ".github/workflows/" + name,
  status: conclusion ? "completed" : "in_progress",
  conclusion,
});
it("requires all CI checks before deploy and waits for the exact commit and branch", () => {
  expect(startDelivery("abc", "main", "", "")).toBeUndefined();
  expect(
    evaluateDelivery(job, [
      run("Build"),
      { ...run("test.yml"), head_sha: "old" },
      { ...run("test.yml"), head_branch: "dev" },
      { ...run("test.yml"), event: "pull_request" },
    ]),
  ).toMatchObject({ phase: "checking", workflow: "test.yml", runUrl: "" });
  expect(evaluateDelivery(job, [run("test.yml", "failure")]).phase).toBe("ci");
  const passing = [run("Build"), run("test.yml")];
  expect(evaluateDelivery(job, passing).phase).toBe("deploying");
  expect(evaluateDelivery(job, [...passing, run("deploy.yml", null)]).phase).toBe("deploying");
  expect(evaluateDelivery(job, [...passing, run("deploy.yml", "cancelled")]).phase).toBe(
    "deployFailed",
  );
  expect(
    evaluateDelivery(job, [
      ...passing,
      run("deploy.yml", "failure"),
      run("deploy.yml", "success", 2),
    ]).phase,
  ).toBe("done");
});
it("supports deployments without CI and CI without deployments", () => {
  expect(evaluateDelivery({ ...job, ci: "" }, [run("deploy.yml", "failure")]).phase).toBe(
    "deployFailed",
  );
  expect(evaluateDelivery({ ...job, ci: "Build", deploy: "" }, [run("Build")]).phase).toBe("done");
});

it("detects push checks before handing the exact revision to Coolify", () => {
  const auto = { ...job, ci: "@auto", deploy: "", started: 1000, coolify: true };
  const check = (status: string | null) => ({ ...run("test", status), event: "push" });
  expect(evaluateDelivery(auto, [], 2000).phase).toBe("checking");
  expect(evaluateDelivery(auto, [check("failure")]).phase).toBe("ci");
  expect(evaluateDelivery(auto, [check(null)]).phase).toBe("checking");
  const after = evaluateDelivery(auto, [
    check("success"),
    { ...run("lint", "skipped"), event: "push" },
  ]);
  expect(after).toMatchObject({ provider: "coolify", phase: "deploying", sha: "abc" });
  const apply = (state: string) => applyDeployment(after, { state, name: "Store", url: "" });
  expect(apply("waiting").phase).toBe("deploying");
  expect(apply("failed").phase).toBe("deployFailed");
  expect(apply("unavailable").unavailable).toBe(true);
  expect(apply("unmatched")).toMatchObject({ phase: "done", unmatched: true });
  expect(apply("success").phase).toBe("done");
});
