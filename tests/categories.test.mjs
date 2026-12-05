import { test } from "node:test";
import assert from "node:assert/strict";
import { getCategoryOptions } from "../src/lib/categories.js";

test("sheet categories include new rows, ignore blanks and duplicates, and separate types", () => {
  const rows = [
    { type: "expense", name: "Đổ xăng" },
    { type: "expense", name: " Tiền internet " },
    { type: "expense", name: "Trợ cấp gia đình" },
    { type: "expense", name: "Đổ xăng" },
    { type: "expense", name: " " },
    { type: "income", name: "Tiết kiệm" }
  ];
  assert.deepEqual(getCategoryOptions(rows, "expense"), ["Đổ xăng", "Tiền internet", "Trợ cấp gia đình"]);
  assert.deepEqual(getCategoryOptions(rows, "income"), ["Tiết kiệm"]);
  assert.deepEqual(getCategoryOptions([], "expense"), []);
});

test("editing keeps a removed historical category only for its original type", () => {
  const initial = { id: "old", type: "expense", category: "Danh mục cũ" };
  assert.deepEqual(getCategoryOptions([], "expense", initial), ["Danh mục cũ"]);
  assert.deepEqual(getCategoryOptions([], "income", initial), []);
  assert.deepEqual(getCategoryOptions([], "expense", { ...initial, id: undefined }), []);
});
