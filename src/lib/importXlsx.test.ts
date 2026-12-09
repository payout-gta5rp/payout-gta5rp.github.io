import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseEmployees } from "./importParse";
import { xlsxToTsv } from "./importXlsx";

async function toTsv(build: (wb: ExcelJS.Workbook) => void): Promise<string> {
  const wb = new ExcelJS.Workbook();
  build(wb);
  const buf = await wb.xlsx.writeBuffer();
  return xlsxToTsv(new Uint8Array(buf).buffer as ArrayBuffer);
}

function rows(tsv: string): string[][] {
  return tsv.split("\n").map((l) => l.split("\t"));
}

describe("xlsx → TSV для импорта сотрудников", () => {
  it("заголовок и три строки", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Паспорт", "Отдел", "Должность"]);
      ws.addRow(["Arthur Graves", "200201", "Офис", "Начальник тюрьмы"]);
      ws.addRow(["Marcus Reed", "100102", "IAD", "Заместитель"]);
      ws.addRow(["Rosa Mendez", "300303", "IAD", "Инспектор"]);
    });
    expect(rows(tsv)).toEqual([
      ["Имя", "Паспорт", "Отдел", "Должность"],
      ["Arthur Graves", "200201", "Офис", "Начальник тюрьмы"],
      ["Marcus Reed", "100102", "IAD", "Заместитель"],
      ["Rosa Mendez", "300303", "IAD", "Инспектор"],
    ]);
    const r = parseEmployees(tsv);
    expect(r.hasHeader).toBe(true);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ name: "Arthur Graves", passport: "200201", dept: "Офис", position: "Начальник тюрьмы" });
  });

  it("паспорт числом — без лишнего .0", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Паспорт"]);
      ws.addRow(["Mark Fisher", 123456]);
    });
    expect(rows(tsv)[1]).toEqual(["Mark Fisher", "123456"]);
    expect(parseEmployees(tsv).rows[0]).toMatchObject({ name: "Mark Fisher", passport: "123456" });
  });

  it("ячейка с формулой — берётся результат", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Паспорт"]);
      ws.getCell("B2").value = { formula: '"123"&"456"', result: 123456 };
      ws.addRow(["Liam Price", "654321"]);
    });
    expect(rows(tsv)[1][1]).toBe("123456");
  });

  it("rich text — текст склеивается", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Паспорт"]);
      ws.getCell("A2").value = { richText: [{ text: "Vivian " }, { text: "Hale", font: { bold: true } }] };
      ws.addRow(["Marcus Reed", "100102"]);
    });
    expect(rows(tsv)[1][0]).toBe("Vivian Hale");
  });

  it("перевод строки внутри ячейки заменяется пробелом", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Должность"]);
      ws.getCell("A2").value = "Marcus Reed";
      ws.getCell("B2").value = "Заместитель\nшефа";
      ws.addRow(["Rosa Mendez", "Инспектор"]);
    });
    expect(rows(tsv)[1][1]).toBe("Заместитель шефа");
    expect(parseEmployees(tsv).rows[0]).toMatchObject({ name: "Marcus Reed", position: "Заместитель шефа" });
  });

  it("пустой первый лист — данные на втором", async () => {
    const tsv = await toTsv((wb) => {
      wb.addWorksheet("Пустой");
      const ws = wb.addWorksheet("Данные");
      ws.addRow(["Имя", "Паспорт"]);
      ws.addRow(["Arthur Graves", "200201"]);
    });
    expect(rows(tsv)).toEqual([
      ["Имя", "Паспорт"],
      ["Arthur Graves", "200201"],
    ]);
  });

  it("пустые строки в середине отбрасываются", async () => {
    const tsv = await toTsv((wb) => {
      const ws = wb.addWorksheet("Лист1");
      ws.addRow(["Имя", "Паспорт"]);
      ws.addRow(["Arthur Graves", "200201"]);
      ws.addRow(["", ""]);
      ws.addRow(["Marcus Reed", "100102"]);
    });
    expect(rows(tsv)).toHaveLength(3);
    expect(parseEmployees(tsv).rows).toHaveLength(2);
  });
});