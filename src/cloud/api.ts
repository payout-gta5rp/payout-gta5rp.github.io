/**
 * Тонкий слой над Supabase: запросы и преобразование строк базы в типы приложения.
 * Все проверки прав — на сервере (RLS и функции), здесь только транспорт.
 */
import type { Branding } from "@/branding";
import type { ClosedWeek, Employee, Entry, OrgConfig } from "@/engine/types";
import { sb } from "./client";

export type OrgRole = "leader" | "deputy" | "head";
export type PlatformRole = "superadmin" | "admin";

export interface OrgSummary {
  id: string;
  name: string;
  short: string;
  /** "admin" — админ платформы без членства в организации (только чтение + назначение лидеров). */
  role: OrgRole | "admin";
  deptIds: string[];
  config: OrgConfig;
  currentStart: string;
  branding: Branding;
  /** Может менять настройки: лидер, суперадмин или заместитель с доступом от лидера (считает база). */
  canSettings: boolean;
}

export interface Profile {
  id: string;
  username: string;
  avatar_url: string | null;
  discord_id: string | null;
}

export interface Member {
  user_id: string;
  role: OrgRole;
  dept_ids: string[];
  /** Заместителю дан доступ к настройкам. */
  can_settings: boolean;
  created_at: string;
  profile?: Profile;
}

export interface AuditRow {
  id: number;
  at: string;
  user_id: string | null;
  action: string;
  details: { old?: Record<string, unknown> | null; new?: Record<string, unknown> | null; [k: string]: unknown } | null;
}

const check = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

// ─────────── Сессия и роли ───────────

export async function myPlatformRole(userId: string): Promise<PlatformRole | null> {
  const r = await sb().from("platform_roles").select("role").eq("user_id", userId).maybeSingle();
  return (check(r) as { role: PlatformRole } | null)?.role ?? null;
}

export async function myOrgs(): Promise<OrgSummary[]> {
  const rows = check(await sb().rpc("my_orgs")) as {
    id: string;
    name: string;
    short: string;
    role: string;
    dept_ids: string[];
    config: OrgConfig;
    current_start: string;
    branding: Branding | null;
    can_settings: boolean | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    short: r.short,
    role: r.role as OrgSummary["role"],
    deptIds: r.dept_ids ?? [],
    config: { ...r.config, name: r.name, short: r.short },
    currentStart: r.current_start,
    branding: r.branding ?? {},
    canSettings: !!r.can_settings,
  }));
}

// ─────────── Данные организации ───────────

export interface EmployeeRow {
  org_id: string;
  id: string;
  name: string;
  passport: string;
  dept_id: string;
  position_id: string;
  active: boolean;
}
export interface InputRow {
  org_id: string;
  employee_id: string;
  counts: Record<string, number>;
  share: number | null;
}
export interface PayoutRow {
  org_id: string;
  employee_id: string;
  manual: number | null;
  adjustments: Entry["adjustments"];
  method_id: string | null;
  paid: boolean;
  paid_at: string | null;
  paid_amount: number | null;
  note: string | null;
}

export const toEmployee = (r: EmployeeRow): Employee => ({
  id: r.id,
  name: r.name,
  passport: r.passport,
  deptId: r.dept_id,
  positionId: r.position_id,
  active: r.active,
});
export const fromEmployee = (org: string, e: Employee): EmployeeRow => ({
  org_id: org,
  id: e.id,
  name: e.name,
  passport: e.passport,
  dept_id: e.deptId,
  position_id: e.positionId,
  active: e.active,
});

export function inputPart(e: Entry | undefined): { counts: Record<string, number>; share: number | null } {
  return { counts: e?.counts ?? {}, share: e?.share ?? null };
}
export function payoutPart(e: Entry | undefined) {
  return {
    manual: e?.manual ?? null,
    adjustments: e?.adjustments ?? [],
    method_id: e?.methodId ?? null,
    paid: !!e?.paid,
    paid_at: e?.paidAt ?? null,
    paid_amount: e?.paidAmount ?? null,
    note: e?.note ?? null,
  };
}
export const inputEmpty = (p: ReturnType<typeof inputPart>) => !Object.keys(p.counts).length && p.share == null;

export function applyInput(e: Entry | undefined, r: Pick<InputRow, "counts" | "share"> | null): Entry {
  const base: Entry = e ? { ...e } : { counts: {}, adjustments: [], paid: false };
  base.counts = r?.counts ?? {};
  base.share = r?.share == null ? undefined : Number(r.share);
  return base;
}
export function applyPayout(e: Entry | undefined, r: Omit<PayoutRow, "org_id" | "employee_id"> | null): Entry {
  const base: Entry = e ? { ...e } : { counts: {}, adjustments: [], paid: false };
  base.manual = r?.manual == null ? undefined : Number(r.manual);
  base.adjustments = r?.adjustments ?? [];
  base.methodId = r?.method_id ?? undefined;
  base.paid = !!r?.paid;
  base.paidAt = r?.paid_at ?? undefined;
  base.paidAmount = r?.paid_amount == null ? undefined : Number(r.paid_amount);
  base.note = r?.note ?? undefined;
  return base;
}

export interface OrgData {
  employees: Employee[];
  entries: Record<string, Entry>;
  archive: ClosedWeek[];
}

export async function loadOrgData(orgId: string, withMoney: boolean): Promise<OrgData> {
  const c = sb();
  const [emps, inputs, payouts, weeks] = await Promise.all([
    c.from("employees").select("*").eq("org_id", orgId),
    c.from("entry_inputs").select("*").eq("org_id", orgId),
    withMoney ? c.from("entry_payouts").select("*").eq("org_id", orgId) : Promise.resolve({ data: [], error: null }),
    withMoney ? c.from("closed_weeks").select("*").eq("org_id", orgId).order("start") : Promise.resolve({ data: [], error: null }),
  ]);
  const entries: Record<string, Entry> = {};
  for (const r of check(inputs) as InputRow[]) entries[r.employee_id] = applyInput(entries[r.employee_id], r);
  for (const r of check(payouts) as PayoutRow[]) entries[r.employee_id] = applyPayout(entries[r.employee_id], r);
  return {
    employees: (check(emps) as EmployeeRow[]).map(toEmployee),
    entries,
    archive: (
      check(weeks) as { id: string; start: string; closed_at: string; config: OrgConfig; members: Employee[]; entries: Record<string, Entry> }[]
    ).map((w) => ({ id: w.id, start: w.start, closedAt: w.closed_at, config: w.config, members: w.members, entries: w.entries })),
  };
}

export async function loadAudit(orgId: string, limit = 60): Promise<AuditRow[]> {
  return check(await sb().from("audit_log").select("*").eq("org_id", orgId).order("id", { ascending: false }).limit(limit)) as AuditRow[];
}

// ─────────── Запись ───────────

export async function upsertEmployees(rows: EmployeeRow[]) {
  if (rows.length) check(await sb().from("employees").upsert(rows));
}
export async function deleteEmployees(org: string, ids: string[]) {
  if (ids.length) check(await sb().from("employees").delete().eq("org_id", org).in("id", ids));
}
export async function upsertInputs(rows: InputRow[]) {
  if (rows.length) check(await sb().from("entry_inputs").upsert(rows));
}
export async function deleteInputs(org: string, ids: string[]) {
  if (ids.length) check(await sb().from("entry_inputs").delete().eq("org_id", org).in("employee_id", ids));
}
export async function upsertPayouts(rows: PayoutRow[]) {
  if (rows.length) check(await sb().from("entry_payouts").upsert(rows));
}

export const rpc = {
  updateOrg: async (org: string, c: OrgConfig) =>
    check(await sb().rpc("update_org", { p_org: org, p_name: c.name, p_short: c.short, p_config: c })),
  setWeekStart: async (org: string, start: string) => check(await sb().rpc("set_week_start", { p_org: org, p_start: start })),
  closeWeek: async (org: string) => check(await sb().rpc("close_week", { p_org: org })) as string,
  reopenLastWeek: async (org: string) => check(await sb().rpc("reopen_last_week", { p_org: org })),
  createOrganization: async (c: OrgConfig, start: string) =>
    check(await sb().rpc("create_organization", { p_name: c.name, p_short: c.short, p_config: c, p_start: start })) as string,
  seedOrganization: async (org: string, employees: Employee[], entries: Record<string, Entry> = {}, weeks: ClosedWeek[] = []) =>
    check(await sb().rpc("seed_organization", { p_org: org, p_employees: employees, p_entries: entries, p_weeks: weeks })),
  createInvite: async (org: string, role: OrgRole, depts: string[] = []) =>
    check(await sb().rpc("create_invite", { p_org: org, p_role: role, p_depts: depts })) as string,
  acceptInvite: async (token: string) => check(await sb().rpc("accept_invite", { p_token: token })) as string,
  setMemberRole: async (org: string, user: string, role: OrgRole, depts: string[] = []) =>
    check(await sb().rpc("set_member_role", { p_org: org, p_user: user, p_role: role, p_depts: depts })),
  removeMember: async (org: string, user: string) => check(await sb().rpc("remove_member", { p_org: org, p_user: user })),
  setPlatformRole: async (user: string, role: PlatformRole | null) =>
    check(await sb().rpc("set_platform_role", { p_user: user, p_role: role })),
  findProfiles: async (q: string) => check(await sb().rpc("find_profiles", { q })) as Profile[],
  setSettingsAccess: async (org: string, user: string, on: boolean) =>
    check(await sb().rpc("set_settings_access", { p_org: org, p_user: user, p_on: on })),
  updateBranding: async (org: string, b: Branding) => check(await sb().rpc("update_branding", { p_org: org, p_branding: b })),
  publishWeek: async (org: string, start: string, payload: unknown, kind: LinkKind = "week") =>
    check(await sb().rpc("publish_week", { p_org: org, p_start: start, p_payload: payload, p_kind: kind })) as string,
  revokeLink: async (org: string, start: string, kind: LinkKind = "week") =>
    check(await sb().rpc("revoke_public_link", { p_org: org, p_start: start, p_kind: kind })),
  submitReport: async (org: string, start: string) => check(await sb().rpc("submit_report", { p_org: org, p_start: start })) as string,
  returnReport: async (org: string, start: string) => check(await sb().rpc("return_report", { p_org: org, p_start: start })),
  submitPayoutReport: async (org: string, start: string, total: number, members: number) =>
    check(await sb().rpc("submit_payout_report", { p_org: org, p_start: start, p_total: total, p_members: members })),
  reviewPayoutReport: async (org: string, start: string, approve: boolean, comment?: string) =>
    check(await sb().rpc("review_payout_report", { p_org: org, p_start: start, p_approve: approve, p_comment: comment ?? null })),
  markPayoutApproved: async (org: string, start: string, total: number, members: number, note?: string) =>
    check(await sb().rpc("mark_payout_approved", { p_org: org, p_start: start, p_total: total, p_members: members, p_note: note ?? null })),
  getPublicWeek: async (token: string) =>
    check(await sb().rpc("get_public_week", { p_token: token })) as {
      payload: unknown;
      updatedAt: string;
      weekStart: string;
      kind?: LinkKind;
      branding?: Branding | null;
    } | null,
  deleteOrganization: async (org: string, name: string) =>
    check(await sb().rpc("delete_organization", { p_org: org, p_confirm_name: name })),
};

/** Публичная ссылка: итог недели (ведомость) или отчёт губернатору. */
export type LinkKind = "week" | "report";

export async function loadPublicLink(org: string, start: string, kind: LinkKind = "week") {
  const r = await sb()
    .from("public_links")
    .select("token, updated_at, revoked_at")
    .eq("org_id", org)
    .eq("week_start", start)
    .eq("kind", kind)
    .maybeSingle();
  return check(r) as { token: string; updated_at: string; revoked_at: string | null } | null;
}

export const publicLink = (token: string) => `${location.origin}${location.pathname}#/p/${token}`;

export async function loadMembers(org: string): Promise<Member[]> {
  const rows = check(await sb().from("memberships").select("user_id, role, dept_ids, can_settings, created_at").eq("org_id", org)) as Member[];
  if (!rows.length) return rows;
  const profiles = check(await sb().from("profiles").select("*").in("id", rows.map((r) => r.user_id))) as Profile[];
  const byId = new Map(profiles.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, profile: byId.get(r.user_id) }));
}

export async function loadInvites(org: string) {
  return check(
    await sb().from("invites").select("*").eq("org_id", org).is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }),
  ) as { token: string; role: OrgRole; dept_ids: string[]; created_at: string; expires_at: string }[];
}

export async function loadPlatformAdmins() {
  const rows = check(await sb().from("platform_roles").select("user_id, role, granted_at")) as { user_id: string; role: PlatformRole; granted_at: string }[];
  if (!rows.length) return [];
  const profiles = check(await sb().from("profiles").select("*").in("id", rows.map((r) => r.user_id))) as Profile[];
  const byId = new Map(profiles.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, profile: byId.get(r.user_id) }));
}

export const inviteLink = (token: string) => `${location.origin}${location.pathname}#/invite/${token}`;

/** Проверка отчёта о премиях админами сервера. */
export interface PayoutReview {
  org_id: string;
  week_start: string;
  status: "submitted" | "approved" | "returned";
  total: number;
  members: number;
  submitted_at: string | null;
  decided_at: string | null;
  external: boolean;
  comment: string | null;
}
const REVIEW_COLS = "org_id, week_start, status, total, members, submitted_at, decided_at, external, comment";

export async function loadReview(org: string, start: string): Promise<PayoutReview | null> {
  const rows = check(await sb().from("payout_reviews").select(REVIEW_COLS).eq("org_id", org).eq("week_start", start)) as PayoutReview[];
  return rows[0] ? { ...rows[0], total: Number(rows[0].total) } : null;
}

/** Очередь админа: отчёты всех организаций, ждущие решения. */
export async function loadReviewQueue(): Promise<PayoutReview[]> {
  const rows = check(
    await sb().from("payout_reviews").select(REVIEW_COLS).eq("status", "submitted").order("submitted_at", { ascending: true }),
  ) as PayoutReview[];
  return rows.map((r) => ({ ...r, total: Number(r.total) }));
}
