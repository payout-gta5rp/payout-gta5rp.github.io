import type { Employee, OrgConfig } from "@/engine/types";
import type { AuditRow } from "./api";

type Row = Record<string, unknown> | null | undefined;

/** Человекочитаемая строка журнала из записи, которую сделал триггер базы. */
export function auditText(r: AuditRow, employees: Employee[], config: OrgConfig): string {
  const o = (r.details?.old ?? null) as Row;
  const n = (r.details?.new ?? null) as Row;
  const empName = (row: Row) => {
    const id = (row?.employee_id ?? row?.id) as string | undefined;
    return employees.find((e) => e.id === id)?.name ?? (row?.name as string) ?? "сотрудник";
  };
  const actionShort = (id: string) => config.actions.find((a) => a.id === id)?.short ?? id;
  const ROLE: Record<string, string> = { leader: "лидер", deputy: "заместитель", head: "начальник отдела" };

  switch (r.action) {
    case "employees.insert":
      return `Добавлен сотрудник ${n?.name}`;
    case "employees.delete":
      return `Удалён сотрудник ${o?.name}`;
    case "employees.update": {
      if (o?.active !== n?.active) return `${n?.name}: ${n?.active ? "включён в премию" : "снят с премии"}`;
      if (o?.dept_id !== n?.dept_id) {
        const d = config.departments.find((x) => x.id === n?.dept_id)?.name ?? n?.dept_id;
        return `${n?.name}: переведён в ${d}`;
      }
      return `${n?.name}: данные изменены`;
    }
    case "entry_inputs.insert":
    case "entry_inputs.update":
    case "entry_inputs.delete": {
      const a = (o?.counts ?? {}) as Record<string, number>;
      const b = (n?.counts ?? {}) as Record<string, number>;
      const diffs = [...new Set([...Object.keys(a), ...Object.keys(b)])]
        .filter((k) => (a[k] ?? 0) !== (b[k] ?? 0))
        .map((k) => `${actionShort(k)} ${a[k] ?? 0} → ${b[k] ?? 0}`);
      if (o?.share !== n?.share && (o?.share != null || n?.share != null)) diffs.push(`% вклада ${o?.share ?? 0} → ${n?.share ?? 0}`);
      return `${empName(n ?? o)}: ${diffs.join(", ") || "ввод очищен"}`;
    }
    case "entry_payouts.insert":
    case "entry_payouts.update": {
      if (o?.paid !== n?.paid) return `${empName(n)}: ${n?.paid ? "выдано" : "отмена выдачи"}`;
      if (o?.method_id !== n?.method_id) {
        const m = config.methods.find((x) => x.id === n?.method_id)?.name ?? n?.method_id;
        return `${empName(n)}: способ выплаты → ${m}`;
      }
      if (JSON.stringify(o?.adjustments) !== JSON.stringify(n?.adjustments)) return `${empName(n)}: бонусы/штрафы изменены`;
      if (o?.note !== n?.note) return `${empName(n)}: примечание`;
      return `${empName(n)}: выплата изменена`;
    }
    case "entry_payouts.delete":
      return `${empName(o)}: выплата удалена`;
    case "memberships.insert":
      return `Новый участник: ${ROLE[n?.role as string] ?? n?.role}`;
    case "memberships.update":
      return `Роль участника: ${ROLE[o?.role as string] ?? o?.role} → ${ROLE[n?.role as string] ?? n?.role}`;
    case "memberships.delete":
      return `Участник снят (${ROLE[o?.role as string] ?? o?.role})`;
    case "week.close":
      return `Неделя ${r.details?.start} закрыта`;
    case "week.reopen":
      return `Неделя ${r.details?.start} открыта заново`;
    case "week.start":
      return `Начало недели → ${r.details?.start}`;
    case "org.config":
      return "Настройки изменены";
    case "org.create":
      return "Организация создана";
    case "org.seed":
      return `Загружены данные: сотрудников ${r.details?.employees ?? 0}, недель ${r.details?.weeks ?? 0}`;
    case "invite.create":
      return `Создано приглашение: ${ROLE[r.details?.role as string] ?? r.details?.role}`;
    default:
      return r.action;
  }
}
