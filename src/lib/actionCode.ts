import type { OrgConfig } from "@/engine/types";

/**
 * Код нового действия в блоке: ПРЕФИКС-номер, например LSSD-01.
 * Префикс — отдел, если блок назван по отделу, иначе короткое название фракции.
 * Номер продолжает уже занятые коды с этим префиксом.
 */
export function nextActionCode(config: Pick<OrgConfig, "short" | "departments" | "actions">, group: string): string {
  const g = group.trim().toLowerCase();
  const dept = config.departments.find((d) => d.name.trim() && g.startsWith(d.name.trim().toLowerCase()));
  const prefix = ((dept?.name ?? config.short) || "ACT").replace(/\s+/g, "").toUpperCase();
  const head = (prefix + "-").toLowerCase();
  const used = config.actions
    .map((a) => a.code.trim().toLowerCase())
    .filter((c) => c.startsWith(head) && /^\d+$/.test(c.slice(head.length)))
    .map((c) => Number(c.slice(head.length)));
  const n = Math.max(0, ...used) + 1;
  return `${prefix}-${String(n).padStart(2, "0")}`;
}
