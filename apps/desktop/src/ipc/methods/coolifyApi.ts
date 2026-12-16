import * as Schema from "effect/Schema";
import type { CoolifyResult } from "@t3tools/contracts";

type Result = typeof CoolifyResult.Type;
export const unavailable: Result = { state: "unavailable", url: "", name: "", connection: "" };
const apps = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      uuid: Schema.String,
      name: Schema.String,
      git_repository: Schema.NullOr(Schema.String),
      git_branch: Schema.NullOr(Schema.String),
    }),
  ),
);
const releases = Schema.decodeUnknownSync(
  Schema.Struct({
    deployments: Schema.Array(
      Schema.Struct({
        commit: Schema.NullOr(Schema.String),
        status: Schema.String,
        pull_request_id: Schema.optional(Schema.NullOr(Schema.Number)),
        deployment_url: Schema.optional(Schema.NullOr(Schema.String)),
        created_at: Schema.optional(Schema.String),
      }),
    ),
  }),
);
export function repositoryName(value: string) {
  return value
    .trim()
    .replace(/^(?:https?:\/\/|ssh:\/\/)?(?:git@)?github\.com[:/]/i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
}
export function instanceOrigin(raw: string, allowHttp = false) {
  const url = new URL(raw.trim());
  if (
    (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(api\/v1\/?)?$/.test(url.pathname)
  )
    throw new Error("Invalid instance");
  return url.origin;
}
export async function checkCoolify(
  origin: string,
  read: (path: string) => Promise<unknown>,
  query?: { repository: string; branch: string; sha: string },
): Promise<Result> {
  const all = apps(await read("applications"));
  if (!query) return { ...unavailable, state: "connected", url: origin };
  if (!/^[a-f0-9]{40,64}$/.test(query.sha) || !query.repository) return unavailable;
  const matched = all.filter(
    (app) =>
      app.git_branch === query.branch &&
      repositoryName(app.git_repository ?? "") === repositoryName(query.repository),
  );
  if (!matched.length) return { ...unavailable, state: "unmatched" };
  const results = await Promise.all(
    matched.map(async (app): Promise<Result> => {
      if (!/^[A-Za-z0-9_-]+$/.test(app.uuid)) return unavailable;
      const rows = releases(
        await read("deployments/applications/" + app.uuid + "?take=50"),
      ).deployments;
      const run = rows
        .filter((row) => !row.pull_request_id && row.commit === query.sha)
        .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0];
      const base = { ...unavailable, name: app.name };
      if (!run) return { ...base, state: "waiting" };
      const link = run.deployment_url ? new URL(run.deployment_url, origin) : null;
      const url = link?.origin === origin && !link.username && !link.password ? link.href : "";
      const state =
        run.status === "finished"
          ? "success"
          : /^(failed|cancelled|canceled|error)/.test(run.status)
            ? "failed"
            : "running";
      return { ...base, url, state };
    }),
  );
  return (
    results.find((r) => r.state === "failed") ??
    results.find((r) => r.state !== "success") ??
    results[0] ??
    unavailable
  );
}
