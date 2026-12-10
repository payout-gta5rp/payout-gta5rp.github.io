import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { writeFileSync } from "node:fs";
import { buildReport } from "./report";
import { buildDemo as buildWorkspace } from "@/dev/demo";

describe("отчёт .xlsx", () => {
  it("LSPD: листы, итоги и формулы", async () => {
    const ws = buildWorkspace("lspd");
    const buf = await buildReport({
      id: "t",
      start: ws.current.start,
      closedAt: new Date().toISOString(),
      config: ws.config,
      members: ws.employees,
      entries: ws.current.entries,
    });
    if (process.env.REPORT_OUT) writeFileSync(process.env.REPORT_OUT, Buffer.from(buf));

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Итог", "Детализация", "Тарифы"]);

    const sum = wb.getWorksheet("Итог")!;
    // Ищем строку ИТОГО
    let totalRow = 0;
    sum.eachRow((row, n) => {
      if (row.getCell(1).value === "ИТОГО") totalRow = n;
    });
    expect(totalRow).toBeGreaterThan(0);
    const g = sum.getCell(totalRow, 7).value as { formula: string; result: number };
    expect(g.formula).toMatch(/^SUM\(G9:G\d+\)$/);
    expect(g.result).toBe(1486600);
    expect((sum.getCell(totalRow, 10).value as { result: number }).result).toBe(1443340);
    // в отчёте нет статусов выдачи
    const texts: string[] = [];
    sum.eachRow((row) => row.eachCell((c) => texts.push(String(c.value))));
    expect(texts.some((t) => /выдано/i.test(t))).toBe(false);

    const det = wb.getWorksheet("Детализация")!;
    const firstGross = det.getRow(5).values as unknown[];
    const grossCell = firstGross[firstGross.length - 1] as { formula: string; result: number };
    expect(grossCell.formula).toContain("Тарифы!$B$3");
    expect(grossCell.formula).toContain("MIN(");
  });
  it("SASPA: люди на ставке есть в детализации — ставка, баллы как показатель, формула «ставка + корректировки»", async () => {
    const ws = buildWorkspace("saspa");
    const config = structuredClone(ws.config);
    config.actions.push({ id: "arr", code: "SA-01", short: "Арест", name: "Арест", group: "Общее", points: 2 });
    const entries = structuredClone(ws.current.entries);
    entries["s01"] = { ...(entries["s01"] ?? { adjustments: [], paid: false }), counts: { arr: 3 } };
    const buf = await buildReport({ id: "t", start: ws.current.start, closedAt: new Date().toISOString(), config, members: ws.employees, entries });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const det = wb.getWorksheet("Детализация")!;
    const name = ws.employees.find((e) => e.id === "s01")!.name;
    let row = 0;
    det.eachRow((r, n) => {
      if (r.getCell(1).value === name) row = n;
    });
    expect(row).toBeGreaterThan(0);
    const vals = det.getRow(row).values as unknown[];
    const gross = vals[vals.length - 1] as { formula: string; result: number };
    expect(gross.result).toBe(250000);
    expect(gross.formula).toMatch(/^[A-Z]+\d+\+[A-Z]+\d+$/);
    expect(vals).toContain(250000); // ставка
    expect((vals[4 + 1] as { result: number }).result).toBe(6); // баллы: 3 × 2

    const sum = wb.getWorksheet("Итог")!;
    let found = false;
    sum.eachRow((r) => {
      if (r.getCell(4).value === name) {
        found = true;
        expect(r.getCell(6).value).toBe(6);
        expect(String(r.getCell(11).value)).toContain("фикс. ставка");
      }
    });
    expect(found).toBe(true);
  });
});
