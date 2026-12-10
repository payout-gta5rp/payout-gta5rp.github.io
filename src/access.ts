/**
 * Что текущий пользователь может делать в интерфейсе. Это только удобство: настоящие проверки — на сервере.
 * В локальном режиме (без облака) доступно всё.
 */
import { useCloud } from "@/cloud/session";

export interface Access {
  cloud: boolean;
  role: "local" | "leader" | "deputy" | "head" | "admin";
  platform: "superadmin" | "admin" | null;
  /** Видит суммы, ведомость, архив, отчёты, статистику в деньгах. */
  seeMoney: boolean;
  /** Вносит баллы / % вклада (начальник — только в своих отделах). */
  editInputs: boolean;
  editEmployees: boolean;
  editPayouts: boolean;
  editSettings: boolean;
  /** Оформление (тема, эмблема) — только лидер и суперадмин. */
  editBranding: boolean;
  closeWeek: boolean;
  /** Видит страницу участников (приглашения, роли). */
  manageMembers: boolean;
  /** Видит отчёт губернатору (руководство и админы платформы). */
  report: boolean;
  /** Пишет, публикует, сдаёт и удаляет черновики отчётов губернатору. */
  editReport: boolean;
  /** Меняет и уничтожает архив: сданные отчёты, закрытые недели (админы сервера и суперадмин). */
  editArchive: boolean;
  /** null — все отделы; иначе только эти. */
  deptScope: string[] | null;
  readOnly: boolean;
}

const FULL: Access = {
  cloud: false,
  role: "local",
  platform: null,
  seeMoney: true,
  editInputs: true,
  editEmployees: true,
  editPayouts: true,
  editSettings: true,
  editBranding: true,
  closeWeek: true,
  manageMembers: false,
  report: true,
  editReport: true,
  editArchive: true,
  deptScope: null,
  readOnly: false,
};

export function useAccess(): Access {
  const status = useCloud((s) => s.status);
  const orgs = useCloud((s) => s.orgs);
  const orgId = useCloud((s) => s.orgId);
  const platform = useCloud((s) => s.platformRole);
  if (status === "off") return FULL;
  const org = orgs.find((o) => o.id === orgId);
  const role = org?.role ?? "admin";
  const manager = role === "leader" || role === "deputy";
  return {
    cloud: true,
    role,
    platform,
    seeMoney: role !== "head",
    editInputs: manager || role === "head",
    editEmployees: manager,
    editPayouts: manager,
    editSettings: !!org?.canSettings,
    editBranding: role === "leader" || platform === "superadmin",
    closeWeek: manager,
    manageMembers: manager || !!platform,
    report: manager || !!platform,
    editReport: manager || !!platform,
    editArchive: !!platform,
    deptScope: role === "head" ? org?.deptIds ?? [] : null,
    readOnly: role === "admin",
  };
}
