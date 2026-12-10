/**
 * Снимок итога недели для публичной ссылки: готовая таблица без настроек и тарифов.
 * Его собирает руководство и отправляет на сервер; по ссылке отдаётся только он.
 */
import { calcWeek } from "@/engine/calc";
import type { Entry, Member, OrgConfig } from "@/engine/types";

export interface PublicRow {
  dept: string;
  name: string;
  position: string;
  passport: string;
  points: number;
  gross: number;
  commission: number;
  net: number;
  paid: boolean;
  paidAt?: string;
}

export interface PublicPayload {
  v: 1;
  orgName: string;
  short: string;
  currency: string;
  start: string;
  closed: boolean;
  generatedAt: string;
  showPoints: boolean;
  depts: { id: string; name: string; color: string }[];
  rows: PublicRow[];
  totals: { members: number; points: number; gross: number; commission: number; net: number; paidNet: number; unpaidNet: number; paidCount: number };
}

export function buildPublicPayload(config: OrgConfig, members: Member[], entries: Record<string, Entry>, start: string, closed: boolean): PublicPayload {
  const calc = calcWeek(config, members, entries);
  const deptIdx = new Map(config.departments.map((d, i) => [d.id, i]));
  const posIdx = new Map(config.positions.map((p, i) => [p.id, i]));
  const byId = new Map(members.map((m) => [m.id, m]));
  const lines = Object.values(calc.lines)
    .filter((l) => l.gross > 0)
    .sort((a, b) => {
      const ma = byId.get(a.employeeId)!;
      const mb = byId.get(b.employeeId)!;
      return (
        (deptIdx.get(a.deptId) ?? 99) - (deptIdx.get(b.deptId) ?? 99) ||
        (posIdx.get(ma.positionId) ?? 99) - (posIdx.get(mb.positionId) ?? 99) ||
        ma.name.localeCompare(mb.name)
      );
    });
  return {
    v: 1,
    orgName: config.name,
    short: config.short,
    currency: config.rules.currency,
    start,
    closed,
    generatedAt: new Date().toISOString(),
    showPoints: config.departments.some((d) => d.mode === "points") || lines.some((l) => l.points > 0),
    depts: config.departments.map((d) => ({ id: d.id, name: d.name, color: d.color })),
    rows: lines.map((l) => {
      const m = byId.get(l.employeeId)!;
      return {
        dept: l.deptId,
        name: m.name,
        position: config.positions.find((p) => p.id === m.positionId)?.name ?? "",
        passport: m.passport,
        points: l.points,
        gross: l.gross,
        commission: l.commission,
        net: l.net,
        paid: l.paid,
        paidAt: l.paid ? entries[l.employeeId]?.paidAt : undefined,
      };
    }),
    totals: {
      members: calc.totals.members,
      points: calc.totals.points,
      gross: calc.totals.gross,
      commission: calc.totals.commission,
      net: calc.totals.net,
      paidNet: calc.totals.paidNet,
      unpaidNet: calc.totals.unpaidNet,
      paidCount: calc.totals.paidCount,
    },
  };
}

const HEAD = ["Отдел", "Должность", "Сотрудник", "Паспорт", "Баллы", "Начислено", "Комиссия", "К выдаче", "Статус"];

function deptName(p: PublicPayload, id: string) {
  return p.depts.find((d) => d.id === id)?.name ?? id;
}

/** Таблица текстом с табуляциями — вставляется через Ctrl+V в WPS, Excel и Google Таблицы как ячейки. */
export function payloadToTsv(p: PublicPayload): string {
  const head = p.showPoints ? HEAD : HEAD.filter((h) => h !== "Баллы");
  const lines = p.rows.map((r) => {
    const cells = [deptName(p, r.dept), r.position, r.name, r.passport, r.points, r.gross, r.commission, r.net, r.paid ? "Выдано" : "Не выдано"];
    if (!p.showPoints) cells.splice(4, 1);
    return cells.join("\t");
  });
  return [head.join("\t"), ...lines].join("\n");
}

/** Простая книга .xlsx из снимка (без формул и тарифов — их по ссылке нет). */
export async function payloadToXlsx(p: PublicPayload): Promise<Blob> {
  const ExcelJS = ((await import("exceljs/dist/exceljs.min.js")) as unknown as { default: typeof import("exceljs") }).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Итог", { views: [{ state: "frozen", ySplit: 3, showGridLines: false }] });
  const head = p.showPoints ? HEAD : HEAD.filter((h) => h !== "Баллы");
  const widths = p.showPoints ? [14, 28, 26, 12, 9, 14, 12, 14, 12] : [14, 28, 26, 12, 14, 12, 14, 12];
  ws.columns = widths.map((w) => ({ width: w }));
  ws.mergeCells(1, 1, 1, head.length);
  const end = new Date(Date.parse(p.start) + 6 * 864e5).toISOString().slice(0, 10);
  ws.getCell(1, 1).value = `${p.short} // ИТОГ НЕДЕЛИ ${p.start.split("-").reverse().join(".")} — ${end.split("-").reverse().join(".")}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  ws.getCell(1, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141A2B" } };
  ws.getRow(1).height = 26;
  ws.mergeCells(2, 1, 2, head.length);
  ws.getCell(2, 1).value = `${p.orgName} · ${p.closed ? "неделя закрыта" : "данные на " + new Date(p.generatedAt).toLocaleString("ru-RU")}`;
  ws.getCell(2, 1).font = { italic: true, color: { argb: "FF6B7280" } };
  head.forEach((h, i) => {
    const c = ws.getCell(3, i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B3350" } };
    c.alignment = { horizontal: "center" };
  });
  p.rows.forEach((r, i) => {
    const cells: (string | number)[] = [deptName(p, r.dept), r.position, r.name, r.passport, r.points, r.gross, r.commission, r.net, r.paid ? "Выдано" : "Не выдано"];
    if (!p.showPoints) cells.splice(4, 1);
    const row = ws.getRow(4 + i);
    cells.forEach((v, j) => {
      const c = row.getCell(j + 1);
      c.value = v;
      if (typeof v === "number" && head[j] !== "Баллы") c.numFmt = "#,##0";
    });
  });
  const total = 4 + p.rows.length;
  const moneyCols = head.map((h, i) => (["Начислено", "Комиссия", "К выдаче", "Баллы"].includes(h) ? i + 1 : 0)).filter(Boolean);
  ws.getCell(total, 1).value = "ИТОГО";
  for (const ci of moneyCols) {
    const letter = ws.getColumn(ci).letter;
    ws.getCell(total, ci).value = { formula: `SUM(${letter}4:${letter}${total - 1})` };
    ws.getCell(total, ci).numFmt = "#,##0";
  }
  ws.getRow(total).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
