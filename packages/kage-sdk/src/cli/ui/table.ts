import { styleText, type ColorLevel } from "../intro/color.js";

export interface KvRow {
  key: string;
  value: string;
  status?: "ok" | "fail" | "unknown";
  statusText?: string;
}

export function formatMark(
  status: "ok" | "fail" | "unknown",
  color: ColorLevel,
): string {
  if (status === "ok") return styleText("✓", color, "mint");
  if (status === "fail") return styleText("✗", color, "error");
  return styleText("?", color, "dim");
}

export function formatKvRows(
  rows: KvRow[],
  color: ColorLevel,
  keyWidth = 12,
): string[] {
  return rows.map((row) => {
    const k = row.key.padEnd(keyWidth, " ");
    const v = row.value;
    if (!row.status) {
      return `${styleText(k, color, "dim")}${v}`;
    }
    const mark = formatMark(row.status, color);
    const st = row.statusText
      ? row.status === "ok"
        ? styleText(row.statusText, color, "mint")
        : row.status === "fail"
          ? styleText(row.statusText, color, "error")
          : styleText(row.statusText, color, "dim")
      : "";
    return `${styleText(k, color, "dim")}${v}  ${mark}${st ? " " + st : ""}`;
  });
}
