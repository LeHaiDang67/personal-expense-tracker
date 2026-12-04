import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";

test("updated Excel library exports two sheets and treats formula-looking text as text", () => {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet([{ "Ghi chú": "=Users!B2", "Số tiền (VNĐ)": 15000 }]);
  XLSX.utils.book_append_sheet(book, sheet, "Giao dịch");
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ "Tổng chi": 15000 }]), "Tổng quan");
  const restored = XLSX.read(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
  assert.deepEqual(restored.SheetNames, ["Giao dịch", "Tổng quan"]);
  assert.equal(restored.Sheets["Giao dịch"].A2.t, "s");
  assert.equal(restored.Sheets["Giao dịch"].A2.f, undefined);
  assert.equal(restored.Sheets["Giao dịch"].B2.v, 15000);
});
