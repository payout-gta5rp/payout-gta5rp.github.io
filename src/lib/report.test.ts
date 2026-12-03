import { describe, expect, it } from "vitest";
import { defaultReport, lineText, missing, newLine, nextReport, numberSlots, reportDepartments, reportPeriod, reportProgress } from "./report";

describe("отчёт губернатору", () => {
  it("числа подставляются в строку по порядку, пустые — многоточием", () => {
    const l = { ...newLine("Было выписано более {n} взысканий, казна пополнена на {n} тысяч"), values: ["3"] };
    expect(numberSlots(l)).toBe(2);
    expect(lineText(l)).toBe("Было выписано более 3 взысканий, казна пополнена на … тысяч");
    expect(lineText({ ...newLine("Участие в ганшопах") })).toBe("Участие в ганшопах");
  });

  it("прогресс считает числа, доказательства и итог по премиям", () => {
    const r = { ...defaultReport({ short: "LSSD" }), lines: [{ ...newLine("Было {n} и {n}"), values: ["1", " "], proof: "https://x" }, newLine("Без чисел")] };
    expect(reportProgress(r)).toEqual({ filled: 2, total: 5 });
    expect(reportProgress({ ...r, bonusTotal: "1$" }).filled).toBe(3);
  });

  it("период и отделы как в документе", () => {
    expect(reportPeriod("2026-11-16")).toBe("16.11.2026 - 22.11.2026");
    const r = defaultReport({ short: "LSSD" });
    const cfg = { departments: [{ name: "ASD" }, { name: "SEB" }] } as never;
    expect(reportDepartments(r, cfg)).toBe("ASD | SEB");
    expect(reportDepartments({ ...r, departments: "ASD | DB" }, cfg)).toBe("ASD | DB");
    expect(r.heading).toContain("LSSD");
  });

  it("следующая неделя: структура та же, цифры, ссылки и итог пустые", () => {
    const r = defaultReport({ short: "LSSD" });
    r.addressee = "Губернатору Fredrich Engelmann";
    r.lines[2] = { ...r.lines[2], values: ["307"], proof: "https://imgur.com/x" };
    r.bonusTotal = "2.500.000$";
    const n = nextReport(r);
    expect(n.addressee).toBe(r.addressee);
    expect(n.lines.map((l) => l.text)).toEqual(r.lines.map((l) => l.text));
    expect(n.lines[2]).toMatchObject({ values: [], proof: "" });
    expect(n.bonusTotal).toBe("");
    expect(r.lines[2].values).toEqual(["307"]); // прошлый отчёт не тронут
  });

  it("подсказка о незаполненном", () => {
    const r = defaultReport({ short: "LSSD" });
    expect(missing(r)).toEqual(["без числа: 7", "без доказательств: 9", "нет итога по премиям"]);
  });
});

describe("выбор недели по дате", () => {
  it("любой день попадает в свою неделю в цикле организации", async () => {
    const { weekStartFor, isIsoDate } = await import("./report");
    expect(weekStartFor("2026-11-18", "2026-12-07")).toBe("2026-11-16"); // среда → понедельник
    expect(weekStartFor("2026-11-22", "2026-12-07")).toBe("2026-11-16"); // воскресенье — та же неделя
    expect(weekStartFor("2026-12-09", "2026-12-07")).toBe("2026-12-07");
    expect(weekStartFor("2026-11-18", "2026-12-06")).toBe("2026-11-15"); // неделя организации с воскресенья
    expect(isIsoDate("2026-11-16")).toBe(true);
    expect(isIsoDate("abc")).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });
});
