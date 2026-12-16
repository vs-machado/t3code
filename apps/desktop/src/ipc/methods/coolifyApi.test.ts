import { it, expect } from "vite-plus/test";
import { checkCoolify, instanceOrigin } from "./coolifyApi.ts";

const origin = "https://coolify.example.org";
const query = { branch: "main", repository: "example/shop", sha: "a".repeat(40) };
const app = {
  uuid: "shop",
  name: "Store",
  git_repository: "git@github.com:Example/Shop.git",
  git_branch: "main",
};
const finished = {
  commit: query.sha,
  status: "finished",
  deployment_url: "/project/p/environment/e/application/a/deployment/d",
};
it("accepts only HTTPS instance origins without credentials", () => {
  expect(instanceOrigin(origin + "/api/v1")).toBe(origin);
  expect(() => instanceOrigin("http://example.org")).toThrow();
  expect(() => instanceOrigin("https://user:secret@example.org")).toThrow();
});
it("does not confuse previews, another branch or an older commit with production", async () => {
  const paths: string[] = [];
  const result = await checkCoolify(
    origin,
    async (path) => {
      paths.push(path);
      if (path === "applications") return [app, { ...app, uuid: "dev", git_branch: "dev" }];
      return {
        deployments: [
          { ...finished, pull_request_id: 4 },
          { ...finished, commit: "b".repeat(40) },
        ],
      };
    },
    query,
  );
  expect(paths).toEqual(["applications", "deployments/applications/shop?take=50"]);
  expect(result.state).toBe("waiting");
  expect((await checkCoolify(origin, async () => [app], { ...query, branch: "stage" })).state).toBe(
    "unmatched",
  );
});
it("requires all matching apps, prefers retries and limits links to the instance", async () => {
  const check = (status: string) =>
    checkCoolify(
      origin,
      async (path) => {
        if (path === "applications") return [app, { ...app, name: "Worker", uuid: "worker" }];
        if (path.includes("worker"))
          return {
            deployments: [
              { ...finished, status: "failed", created_at: "2026-01-01" },
              { ...finished, status, created_at: "2026-01-02" },
            ],
          };
        return { deployments: [finished] };
      },
      query,
    );
  expect(await check("failed")).toMatchObject({
    state: "failed",
    name: "Worker",
    url: origin + finished.deployment_url,
  });
  expect((await check("in_progress")).state).toBe("running");
  expect((await check("finished")).state).toBe("success");
  expect(
    (
      await checkCoolify(
        origin,
        async (path) =>
          path === "applications"
            ? [app]
            : { deployments: [{ ...finished, deployment_url: "https://other.example.org" }] },
        query,
      )
    ).url,
  ).toBe("");
});
