import { read, utils, write } from "@e965/xlsx";
import { expect, it } from "vite-plus/test";
import { convertLegacyWorkbook } from "./legacyWorkbook";
import { prepareOffice } from "./officeArchive";

it.each(["biff5", "biff8"] as const)("prepares %s for the spreadsheet viewer", async (bookType) => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["Pre?o", 42.75]]), "Dados");
  utils.book_append_sheet(book, utils.aoa_to_sheet([[false]]), "Resumo");
  const source = write(book, { type: "array", bookType }) as ArrayBuffer;
  const result = await prepareOffice(convertLegacyWorkbook(source), "xlsx");
  expect(result.view).toBeDefined();
  const opened = read(result.bytes, { type: "array" });
  expect(opened.SheetNames).toEqual(["Dados", "Resumo"]);
  expect(opened.Sheets.Dados?.A1.v).toBe("Pre?o");
  expect(opened.Sheets.Dados?.B1.v).toBe(42.75);
  expect(opened.Sheets.Resumo?.A1.v).toBe(false);
});

it("rejects unrelated bytes instead of displaying them as a spreadsheet", () => {
  expect(() => convertLegacyWorkbook(new ArrayBuffer(32))).toThrow();
});
