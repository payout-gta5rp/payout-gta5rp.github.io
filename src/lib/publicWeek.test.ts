import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildDemo } from "@/dev/demo";
import { buildPublicPayload, payloadToTsv, payloadToXlsx } from "./publicWeek";

describe("публичный итог недели", () => {
  const ws = buildDemo("lspd");
  const p = buildPublicPayload(ws.config, ws.employees, ws.current.entries, ws.current.start, true);

  it("снимок содержит только итоговую таблицу — без настроек и тарифов", () => {
    expect(p.rows).toHaveLength(7);
    expect(p.totals).toMatchObject({ points: 2670, gross: 1486600, commission: 43260, net: 1443340 });
    const text = JSON.stringify(p);
    expect(text).not.toContain("pointPrice");
    expect(text).not.toContain("commissionPct");
    expect(text).not.toContain("weeklyCap");
    // порядок как в отделах и должностях: шеф первым
    expect(p.rows[0]).toMatchObject({ name: "Vivian Hale", position: "Шеф", gross: 239000, net: 232045 });
    // о выдаче в отчёте ни слова — это дело раздела «Выдача»
    expect(text).not.toContain("paid");
  });

  it("«Скопировать таблицу» даёт строки с табуляциями — вставляются как ячейки", () => {
    const lines = payloadToTsv(p).split("\n");
    expect(lines).toHaveLength(8);
    expect(lines[0].split("\t")).toEqual(["Отдел", "Должность", "Сотрудник", "Паспорт", "Баллы", "Начислено", "Комиссия", "К выдаче"]);
    expect(lines[1].split("\t")).toEqual(["Офис шефа", "Шеф", "Vivian Hale", "100101", "478", "239000", "6955", "232045"]);
  });

  it(".xlsx: таблица и итоговая строка с формулами", async () => {
    const blob = await payloadToXlsx(p);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const sh = wb.getWorksheet("Итог")!;
    expect(sh.getCell("C4").value).toBe("Vivian Hale");
    const total = sh.getCell(11, 8).value as { formula: string };
    expect(sh.getCell(11, 1).value).toBe("ИТОГО");
    expect(total.formula).toBe("SUM(H4:H10)");
  });
});
