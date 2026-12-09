import type * as ExcelTypes from "exceljs";

type Excel = typeof ExcelTypes;

/**
 * Файл .xlsx сотрудников → TSV (строки через \n, ячейки через \t) —
 * тот же формат, который уже умеет разбирать parseEmployees.
 * ExcelJS грузится динамически, как в отчёте, чтобы не раздувать сайт.
 */
async function loadExcel(): Promise<Excel> {
  const mod = (await import("exceljs/dist/exceljs.min.js")) as unknown as { default: Excel };
  return mod.default;
}

export async function xlsxToTsv(data: ArrayBuffer): Promise<string> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  // Данные могут быть на любом листе — берём первый непустой
  for (const ws of wb.worksheets) {
    const rows = sheetRows(ws);
    if (rows.length) return rows.map((r) => r.join("\t")).join("\n");
  }
  return "";
}

function sheetRows(ws: ExcelTypes.Worksheet): string[][] {
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] = clean(cellText(cell.value));
    });
    // Пустые столбцы справа отбрасываются
    while (cells.length && cells[cells.length - 1] === "") cells.pop();
    if (cells.some((c) => c !== "")) rows.push(cells);
  });
  return rows;
}

/** Значение ячейки → текст: rich text, формула → результат, дата → дд.мм.гггг, ссылка → её текст. */
function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return dateText(v);
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.richText) return (o.richText as { text?: string }[]).map((t) => t.text ?? "").join("");
    if ("formula" in o) return cellText(o.result);
    if ("hyperlink" in o) return typeof o.text === "string" ? o.text : String(o.hyperlink);
    return String(o);
  }
  return String(v);
}

function dateText(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** TAB, CR и LF внутри ячейки ломают TSV — заменяем пробелом. */
const clean = (s: string) => s.replace(/[\t\r\n]/g, " ");