import { read, write } from "@e965/xlsx";
import { isCompoundOfficeFile } from "./officeEncryptedStreams";
import { PreviewError } from "./previewFailure";

// Keep BIFF parsing and serialization in the preview worker. Display stored
// values without carrying macros or executable formulas into the viewer.
export function convertLegacyWorkbook(bytes: ArrayBuffer): ArrayBuffer {
  const header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const rawBiff = header[0] === 9 && [0, 2, 4, 8].includes(header[1] ?? -1);
  if (!rawBiff && !isCompoundOfficeFile(bytes)) throw new PreviewError({ code: "office-invalid" });
  const workbook = read(bytes, {
    type: "array",
    cellFormula: false,
    cellHTML: false,
    cellNF: true,
    cellStyles: true,
    bookVBA: false,
  });
  if (!workbook.SheetNames.length) throw new PreviewError({ code: "office-invalid" });
  return write(workbook, { bookType: "xlsx", type: "array", compression: true }) as ArrayBuffer;
}
