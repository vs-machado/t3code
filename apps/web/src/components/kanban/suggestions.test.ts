import { expect, it } from "vite-plus/test";
import { decodeIdeas } from "./suggestions";
it("keeps three distinct actionable suggestions, including non-ASCII text", () => {
  const tasks = [" A ", "a", " ", "B", "C", "D"].map((title) => ({
    title,
    description: "Verificar a pagina\u00e7\u00e3o",
  }));
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ tasks }))));
  const ideas = decodeIdeas(encoded);
  expect(ideas.map((t) => t.title)).toEqual(["A", "B", "C"]);
  expect(ideas[0]?.description).toBe(tasks[0]?.description);
});
it("rejects unexpected model output", () => {
  expect(() => decodeIdeas(btoa('{"tasks":[{"title":"bad"}]}'))).toThrow();
});
