/**
 * Облачная сессия: вход через Discord, список организаций, загрузка выбранной организации
 * в основное хранилище и двусторонняя синхронизация (изменения → база, база → все открытые окна).
 *
 * Идея синхронизации: интерфейс работает с тем же хранилищем, что и в локальном режиме.
 * `synced` — последнее состояние, совпадающее с сервером. Любое локальное изменение
 * (ввод, отмена, повтор) сравнивается с ним, разница отправляется пачкой. Изменения других
 * людей приходят через Realtime и применяются, если у нас нет своей неотправленной правки той же строки.
 */
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import { create } from "zustand";
import { toast } from "sonner";
import type { ClosedWeek, Employee, Entry, OrgConfig } from "@/engine/types";
import { setCloudAdapter, useStore } from "@/store";
import {
  applyInput,
  applyPayout,
  deleteEmployees,
  deleteInputs,
  fromEmployee,
  inputEmpty,
  inputPart,
  loadAudit,
  loadOrgData,
  myOrgs,
  myPlatformRole,
  payoutPart,
  rpc,
  toEmployee,
  upsertEmployees,
  upsertInputs,
  upsertPayouts,
  type AuditRow,
  type EmployeeRow,
  type InputRow,
  type OrgSummary,
  type PayoutRow,
  type PlatformRole,
} from "./api";
import { cloudEnabled, sb } from "./client";

export type CloudStatus = "off" | "loading" | "signedOut" | "noOrg" | "ready" | "error";

interface CloudState {
  status: CloudStatus;
  error?: string;
  user: { id: string; name: string; avatar: string | null } | null;
  platformRole: PlatformRole | null;
  orgs: OrgSummary[];
  orgId: string | null;
  audit: AuditRow[];
  saving: boolean;
  init: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  selectOrg: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  reloadAudit: () => Promise<void>;
}

const ORG_KEY = "payout:org";
const INVITE_KEY = "payout:invite";

export const useCloud = create<CloudState>()((set, get) => ({
  status: cloudEnabled ? "loading" : "off",
  user: null,
  platformRole: null,
  orgs: [],
  orgId: null,
  audit: [],
  saving: false,

  init: async () => {
    if (!cloudEnabled) return;
    const { data } = await sb().auth.getSession();
    sb().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && !get().user) void onSession(session);
      if (event === "SIGNED_OUT") {
        teardown();
        set({ status: "signedOut", user: null, orgs: [], orgId: null, platformRole: null });
      }
    });
    await onSession(data.session);
  },

  signIn: async () => {
    const redirectTo = location.origin + location.pathname;
    const { error } = await sb().auth.signInWithOAuth({ provider: "discord", options: { redirectTo, scopes: "identify" } });
    if (error) toast.error(error.message);
  },

  signOut: async () => {
    await sb().auth.signOut();
  },

  selectOrg: async (id) => {
    const org = get().orgs.find((o) => o.id === id);
    if (!org) return;
    localStorage.setItem(ORG_KEY, id);
    set({ orgId: id, status: "loading" });
    try {
      await loadOrg(org);
      set({ status: "ready" });
      void get().reloadAudit();
    } catch (e) {
      set({ status: "error", error: (e as Error).message });
    }
  },

  refresh: async () => {
    const user = get().user;
    if (!user) return;
    set({ status: "loading" });
    try {
      // Приглашение, по которому пришли до входа
      const token = sessionStorage.getItem(INVITE_KEY);
      let invitedOrg: string | null = null;
      if (token) {
        sessionStorage.removeItem(INVITE_KEY);
        try {
          invitedOrg = await rpc.acceptInvite(token);
          toast.success("Приглашение принято");
        } catch (e) {
          toast.error((e as Error).message);
        }
      }
      const [platformRole, orgs] = await Promise.all([myPlatformRole(user.id), myOrgs()]);
      set({ platformRole, orgs });
      if (!orgs.length) {
        teardown();
        set({ status: "noOrg", orgId: null });
        return;
      }
      const saved = invitedOrg ?? get().orgId ?? localStorage.getItem(ORG_KEY);
      await get().selectOrg(orgs.some((o) => o.id === saved) ? saved! : orgs[0].id);
    } catch (e) {
      set({ status: "error", error: (e as Error).message });
    }
  },

  reloadAudit: async () => {
    const { orgId, orgs } = get();
    const org = orgs.find((o) => o.id === orgId);
    if (!org || org.role === "head") return set({ audit: [] });
    try {
      set({ audit: await loadAudit(org.id) });
    } catch {
      /* журнал необязателен */
    }
  },
}));

async function onSession(session: Session | null) {
  if (!session) {
    useCloud.setState({ status: "signedOut", user: null });
    return;
  }
  const m = session.user.user_metadata ?? {};
  useCloud.setState({
    user: { id: session.user.id, name: m.full_name ?? m.name ?? m.user_name ?? "Без имени", avatar: m.avatar_url ?? null },
  });
  await useCloud.getState().refresh();
}

/** Запомнить приглашение до входа: примем его сразу после авторизации. */
export function rememberInvite(token: string) {
  sessionStorage.setItem(INVITE_KEY, token);
}
export async function acceptInviteNow(token: string) {
  const orgId = await rpc.acceptInvite(token);
  toast.success("Приглашение принято");
  await useCloud.getState().refresh();
  await useCloud.getState().selectOrg(orgId);
}

export function currentOrg(): OrgSummary | undefined {
  const s = useCloud.getState();
  return s.orgs.find((o) => o.id === s.orgId);
}

// ═══════════════════ Синхронизация ═══════════════════

interface Synced {
  config: OrgConfig;
  start: string;
  employees: Map<string, string>; // id → JSON
  inputs: Map<string, string>;
  payouts: Map<string, string>;
}

let synced: Synced | null = null;
let channel: RealtimeChannel | null = null;
let applyingRemote = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribeStore: (() => void) | null = null;

const j = (v: unknown) => JSON.stringify(v);

function snapshot(): Synced {
  const s = useStore.getState();
  return {
    config: s.config,
    start: s.current.start,
    employees: new Map(s.employees.map((e) => [e.id, j(e)])),
    inputs: new Map(Object.entries(s.current.entries).map(([id, e]) => [id, j(inputPart(e))])),
    payouts: new Map(Object.entries(s.current.entries).map(([id, e]) => [id, j(payoutPart(e))])),
  };
}

function teardown() {
  if (channel) void sb().removeChannel(channel);
  channel = null;
  synced = null;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
}

function withRemote(fn: () => void) {
  applyingRemote = true;
  try {
    fn();
  } finally {
    applyingRemote = false;
  }
}

async function loadOrg(org: OrgSummary) {
  teardown();
  const money = org.role !== "head";
  const data = await loadOrgData(org.id, money);
  withRemote(() =>
    useStore.setState({
      config: org.config,
      employees: data.employees,
      current: { start: org.currentStart, entries: data.entries },
      archive: data.archive,
      demo: false,
      onboarded: true,
      log: [],
      past: [],
      future: [],
    }),
  );
  synced = snapshot();
  subscribeRealtime(org);
  if (!unsubscribeStore) unsubscribeStore = useStore.subscribe(() => !applyingRemote && synced && scheduleFlush());
  setCloudAdapter({ closeWeek, reopenLast });
}

function scheduleFlush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flush(), 350);
}

/** Есть ли у нас неотправленная правка этой строки (тогда чужое изменение не применяем — наше всё равно уйдёт следом). */
function dirty(kind: "employees" | "inputs" | "payouts", id: string): boolean {
  if (!synced || !flushTimer) return false;
  const now = snapshot();
  return now[kind].get(id) !== synced[kind].get(id);
}

async function flush() {
  flushTimer = null;
  const org = currentOrg();
  if (!org || !synced) return;
  const before = synced;
  const after = snapshot();
  const s = useStore.getState();
  const role = org.role;
  const canManage = role === "leader" || role === "deputy";
  const canInput = canManage || role === "head";

  const empUpserts: EmployeeRow[] = [];
  const empDeletes: string[] = [];
  const inUpserts: InputRow[] = [];
  const inDeletes: string[] = [];
  const payUpserts: PayoutRow[] = [];

  if (canManage) {
    for (const e of s.employees) if (before.employees.get(e.id) !== after.employees.get(e.id)) empUpserts.push(fromEmployee(org.id, e));
    for (const id of before.employees.keys()) if (!after.employees.has(id)) empDeletes.push(id);
  }
  if (canInput) {
    const ids = new Set([...before.inputs.keys(), ...after.inputs.keys()]);
    for (const id of ids) {
      if (before.inputs.get(id) === after.inputs.get(id)) continue;
      if (!after.employees.has(id)) continue;
      const part = inputPart(s.current.entries[id]);
      if (inputEmpty(part)) {
        if (before.inputs.has(id)) inDeletes.push(id);
      } else inUpserts.push({ org_id: org.id, employee_id: id, ...part });
    }
  }
  if (canManage) {
    for (const [id, v] of after.payouts) {
      if (before.payouts.get(id) === v || !after.employees.has(id)) continue;
      payUpserts.push({ org_id: org.id, employee_id: id, ...payoutPart(s.current.entries[id]) });
    }
  }
  const configChanged = role === "leader" && j(before.config) !== j(after.config);
  const startChanged = canManage && before.start !== after.start;

  if (!empUpserts.length && !empDeletes.length && !inUpserts.length && !inDeletes.length && !payUpserts.length && !configChanged && !startChanged) {
    synced = after;
    return;
  }

  useCloud.setState({ saving: true });
  try {
    // Порядок важен: сначала сотрудники (на них ссылаются записи)
    await upsertEmployees(empUpserts);
    await Promise.all([upsertInputs(inUpserts), upsertPayouts(payUpserts), deleteInputs(org.id, inDeletes)]);
    await deleteEmployees(org.id, empDeletes);
    if (configChanged) await rpc.updateOrg(org.id, after.config);
    if (startChanged) await rpc.setWeekStart(org.id, after.start);
    synced = after;
    if (configChanged) {
      useCloud.setState({
        orgs: useCloud.getState().orgs.map((o) => (o.id === org.id ? { ...o, name: after.config.name, short: after.config.short, config: after.config } : o)),
      });
    }
  } catch (e) {
    toast.error("Не удалось сохранить: " + (e as Error).message, { description: "Загружаю актуальные данные с сервера" });
    await useCloud.getState().selectOrg(org.id);
  } finally {
    useCloud.setState({ saving: false });
  }
}

function subscribeRealtime(org: OrgSummary) {
  const filter = `org_id=eq.${org.id}`;
  channel = sb()
    .channel("org:" + org.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "employees", filter }, (p) => {
      const row = (p.new && Object.keys(p.new).length ? p.new : p.old) as EmployeeRow;
      if (dirty("employees", row.id)) return;
      withRemote(() => {
        const s = useStore.getState();
        const employees: Employee[] =
          p.eventType === "DELETE" ? s.employees.filter((e) => e.id !== row.id) : upsertById(s.employees, toEmployee(row));
        useStore.setState({ employees });
      });
      if (synced) {
        if (p.eventType === "DELETE") synced.employees.delete(row.id);
        else synced.employees.set(row.id, j(toEmployee(row)));
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "entry_inputs", filter }, (p) => {
      const row = (p.eventType === "DELETE" ? p.old : p.new) as InputRow;
      if (dirty("inputs", row.employee_id)) return;
      remoteEntry(row.employee_id, (e) => applyInput(e, p.eventType === "DELETE" ? null : row));
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "entry_payouts", filter }, (p) => {
      const row = (p.eventType === "DELETE" ? p.old : p.new) as PayoutRow;
      if (dirty("payouts", row.employee_id)) return;
      remoteEntry(row.employee_id, (e) => applyPayout(e, p.eventType === "DELETE" ? null : row));
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "closed_weeks", filter }, () => void reloadSoon())
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "organizations", filter: `id=eq.${org.id}` }, () => void reloadSoon())
    .subscribe();
}

function remoteEntry(id: string, fn: (e: Entry | undefined) => Entry) {
  withRemote(() => {
    const s = useStore.getState();
    const entries = { ...s.current.entries, [id]: fn(s.current.entries[id]) };
    useStore.setState({ current: { ...s.current, entries } });
  });
  if (synced) {
    const e = useStore.getState().current.entries[id];
    synced.inputs.set(id, j(inputPart(e)));
    synced.payouts.set(id, j(payoutPart(e)));
  }
}

let reloadTimer: ReturnType<typeof setTimeout> | null = null;
/** Неделю закрыли или поменяли настройки — проще перезагрузить организацию целиком. */
function reloadSoon() {
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    reloadTimer = null;
    if (flushTimer) await flush();
    const st = useCloud.getState();
    const orgs = await myOrgs();
    useCloud.setState({ orgs });
    if (st.orgId && orgs.some((o) => o.id === st.orgId)) await loadOrg(orgs.find((o) => o.id === st.orgId)!);
  }, 400);
}

function upsertById(list: Employee[], e: Employee): Employee[] {
  const i = list.findIndex((x) => x.id === e.id);
  if (i < 0) return [...list, e];
  const next = [...list];
  next[i] = e;
  return next;
}

// ─────────── Неделя: закрыть / открыть заново (на сервере) ───────────

async function closeWeek(): Promise<ClosedWeek> {
  const org = currentOrg()!;
  if (flushTimer) await flush();
  const id = await rpc.closeWeek(org.id);
  const orgs = await myOrgs();
  useCloud.setState({ orgs });
  await loadOrg(orgs.find((o) => o.id === org.id)!);
  void useCloud.getState().reloadAudit();
  return useStore.getState().archive.find((w) => w.id === id)!;
}

async function reopenLast(): Promise<void> {
  const org = currentOrg()!;
  if (flushTimer) await flush();
  await rpc.reopenLastWeek(org.id);
  const orgs = await myOrgs();
  useCloud.setState({ orgs });
  await loadOrg(orgs.find((o) => o.id === org.id)!);
  void useCloud.getState().reloadAudit();
}

/** Создать организацию в облаке (суперадмин) и загрузить в неё людей и, по желанию, неделю с архивом. */
export async function createCloudOrganization(
  config: OrgConfig,
  employees: Employee[],
  start: string,
  entries: Record<string, Entry> = {},
  archive: ClosedWeek[] = [],
): Promise<string> {
  const id = await rpc.createOrganization(config, start);
  if (employees.length || archive.length) await rpc.seedOrganization(id, employees, entries, archive);
  await useCloud.getState().refresh();
  return id;
}
