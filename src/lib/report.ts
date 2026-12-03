/**
 * Еженедельный отчёт губернатору: документ недели, который пишет лидер.
 * Цифры и ссылки на доказательства вносятся руками; программа подставляет только
 * период и список отделов. Структура (шапка, строки, подпись) переносится на
 * следующую неделю — заполнять заново нужно только цифры и ссылки.
 */
import { addDays } from "@/data/templates";
import type { OrgConfig } from "@/engine/types";
import { dmy } from "./format";

export interface ReportLine {
  id: string;
  /** Текст строки; каждое {n} — место для числа, например «Было выписано {n} штрафов». */
  text: string;
  /** Числа по порядку {n} в тексте. */
  values: string[];
  /** Ссылка на доказательства («Док-ва»). */
  proof: string;
}

export interface ReportLeader {
  id: string;
  title: string;
  /** Имена, каждое с новой строки. */
  names: string;
}

export interface ReportData {
  title: string;
  addressee: string;
  leadership: ReportLeader[];
  /** null — список отделов из настроек организации. */
  departments: string | null;
  heading: string;
  lines: ReportLine[];
  signTitle: string;
  signName: string;
  /** Итог по премиям — вносится руками, не из расчёта премий в программе. */
  bonusTotal: string;
}

export const PLACEHOLDER = "{n}";

const rid = () => Math.random().toString(36).slice(2, 10);

export const newLine = (text = ""): ReportLine => ({ id: rid(), text, values: [], proof: "" });
export const newLeader = (title = "", names = ""): ReportLeader => ({ id: rid(), title, names });

/** Первый отчёт организации — по образцу отчёта LSSD. */
export function defaultReport(config: Pick<OrgConfig, "short">): ReportData {
  const s = config.short || "организации";
  return {
    title: "Еженедельный отчёт",
    addressee: "Губернатору ",
    leadership: [newLeader("Руководитель", ""), newLeader("Заместители", "")],
    departments: null,
    heading: `Силовой структурой ${s} в течение прошлой недели было совершено:`,
    lines: [
      newLine("Было завезено {n} аптечек с медикаментами и {n} материалов"),
      newLine("Была оказана помощь в отбитии поездов"),
      newLine("Было выписано {n} штрафов"),
      newLine("Было заключено под стражу в КПЗ/следственный изолятор {n} человек"),
      newLine("Было изъято {n} различных лицензий"),
      newLine(`Было выписано более {n} дисциплинарных взысканий, казна ${s} была пополнена более чем на {n} тысяч`),
      newLine("Было принято {n} человек в структуру"),
      newLine("Было уволено {n} человек"),
      newLine("Участие в ганшопах"),
    ],
    signTitle: s,
    signName: "",
    bonusTotal: "",
  };
}

/** Отчёт следующей недели: та же структура, цифры, ссылки и итог — пустые. */
export function nextReport(prev: ReportData): ReportData {
  return {
    ...structuredClone(prev),
    lines: prev.lines.map((l) => ({ ...l, values: [], proof: "" })),
    bonusTotal: "",
  };
}

/** «16.11.2026 - 22.11.2026» — как в документе. */
export const reportPeriod = (start: string) => `${dmy(start)} - ${dmy(addDays(start, 6))}`;

export const reportDepartments = (r: ReportData, config: Pick<OrgConfig, "departments">) =>
  r.departments ?? config.departments.map((d) => d.name).join(" | ");

/** Сколько чисел в строке. */
export const numberSlots = (l: Pick<ReportLine, "text">) => l.text.split(PLACEHOLDER).length - 1;

/** Части строки: текст и места для чисел по очереди (для поля ввода прямо в предложении). */
export const lineParts = (l: Pick<ReportLine, "text">) => l.text.split(PLACEHOLDER);

/** Строка в готовом виде: числа подставлены, пустое — «…». */
export const lineText = (l: ReportLine) =>
  lineParts(l).reduce((out, part, i) => (i ? out + (l.values[i - 1]?.trim() || "…") + part : part), "");

/** Что ещё не заполнено — подсказка перед отправкой. */
export function missing(r: ReportData): string[] {
  const out: string[] = [];
  const noNum = r.lines.filter((l) => Array.from({ length: numberSlots(l) }, (_, i) => l.values[i]?.trim()).some((v) => !v)).length;
  const noProof = r.lines.filter((l) => !l.proof.trim()).length;
  if (noNum) out.push(`без числа: ${noNum}`);
  if (noProof) out.push(`без доказательств: ${noProof}`);
  if (!r.bonusTotal.trim()) out.push("нет итога по премиям");
  return out;
}

/** Сколько полей отчёта заполнено: числа, доказательства и итог по премиям. */
export function reportProgress(r: ReportData): { filled: number; total: number } {
  let filled = r.bonusTotal.trim() ? 1 : 0;
  let total = 1;
  for (const l of r.lines) {
    const slots = numberSlots(l);
    total += slots + 1;
    filled += Array.from({ length: slots }, (_, i) => l.values[i]?.trim()).filter(Boolean).length + (l.proof.trim() ? 1 : 0);
  }
  return { filled, total };
}

/** Только http(s)-ссылки становятся кликабельными. */
export const safeUrl = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : null);

/** Снимок отчёта для публичной ссылки: только сам документ. */
export interface PublicReport {
  report: ReportData;
  start: string;
  short: string;
  orgName: string;
  departments: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (s: string | undefined): s is string => !!s && ISO.test(s) && !Number.isNaN(Date.parse(s));

/** Начало недели, в которую попадает день, — в цикле недель организации (от её текущей недели). */
export function weekStartFor(day: string, anchor: string): string {
  const ms = 86_400_000;
  const diff = Math.round((Date.parse(day) - Date.parse(anchor)) / ms);
  return addDays(anchor, Math.floor(diff / 7) * 7);
}
