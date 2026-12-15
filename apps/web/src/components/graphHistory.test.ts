import { expect, it } from "vite-plus/test";
import { graphRows, parseGraph } from "./graphHistory";

it("connects merge parents and filters by local ancestry", () => {
  const [merge, left, right, base] = ["a", "b", "c", "d"].map((c) => c.repeat(40));
  const data = parseGraph(
    [
      "PS> git log",
      `T3G:${merge}|${left} ${right}|123|HEAD -> main|Ada|Merge`,
      `T3G:${left}|${base}|122||Ada|Work`,
      `T3G:${right}|${base}|121|topic|Bia|Local | only`,
      `T3G:${base}||120||Ada|Root`,
    ].join("\r\n"),
  );
  expect(data).toHaveLength(4);
  expect(graphRows(data, "topic").map((row) => row.commit.subject)).toEqual([
    "Local | only",
    "Root",
  ]);
  const rows = graphRows(data, "");
  expect(rows[0]?.edges).toHaveLength(2);
  expect(rows[2]?.lane).toBe(1);
  expect(rows[3]?.lane).toBe(0);
  expect(rows[3]?.edges).toEqual([]);
});

it("keeps multiline descriptions separate from the next commit and terminal prompt", () => {
  const first = "a".repeat(40);
  const next = "b".repeat(40);
  const history = [
    `T3G:${first}|${next}|42||Ada|Title | one`,
    "First line",
    "",
    "Second | paragraph",
    `T3END:${first}`,
    `T3G:${next}||41||Bob|Title two`,
    "",
    `T3END:${next}`,
    "PS> echo T3_GRAPH_DONE",
  ].join("\r\n");
  expect(parseGraph(history).map((c) => [c.subject, c.body])).toEqual([
    ["Title | one", "First line\n\nSecond | paragraph"],
    ["Title two", ""],
  ]);
});
