export function getCategoryOptions(rows, type, initial) {
  const names = rows
    .filter(row => row.type === type)
    .map(row => String(row.name || "").trim())
    .filter(Boolean);
  // Keep the original category when editing a transaction, even after removal
  // from the sheet. Switching type must only offer categories for that type.
  if (initial?.id && initial.type === type && initial.category) names.push(initial.category);
  return [...new Set(names)];
}
