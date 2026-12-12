import { expect, it } from "vite-plus/test";
import { fileGitStatus } from "./fileGitStatus";

it("distinguishes changes, staged additions, untracked files, renames and ignored folders", () => {
  expect(
    fileGitStatus(
      [{ path: "cache", kind: "directory", ignored: true }],
      "/repo/src",
      "/repo",
      [
        { path: "src/main.ts", changeType: "change", previousPath: null },
        { path: "src/a", changeType: "new", previousPath: null },
        { path: "src/u", changeType: "new", previousPath: null },
        { path: "src/r", changeType: "rename-changed", previousPath: "old" },
        { path: "src/d", changeType: "deleted", previousPath: null },
        { path: "other/main.ts", changeType: "change", previousPath: null },
      ],
      [{ path: "src/a" }],
    ),
  ).toEqual([
    { path: "main.ts", status: "modified" },
    { path: "a", status: "added" },
    { path: "u", status: "untracked" },
    { path: "r", status: "renamed" },
    { path: "d", status: "deleted" },
    { path: "cache/", status: "ignored" },
  ]);
});

it("handles Windows roots and clears decorations after a clean status", () => {
  expect(
    fileGitStatus(
      [],
      "C:\\Repo",
      "c:\\repo",
      [{ path: "src/app.ts", previousPath: null }],
      undefined,
    ),
  ).toEqual([{ path: "src/app.ts", status: "modified" }]);
  expect(fileGitStatus([], "/repo", "/repo", [], undefined)).toEqual([]);
});
