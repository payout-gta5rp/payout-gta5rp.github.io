/**
 * Проверка прав доступа на настоящем Postgres (PGlite): накатываем миграции поверх
 * заглушки того, что даёт Supabase (роли anon/authenticated, схема auth, auth.uid()),
 * и действуем от имени разных пользователей.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = join(__dirname, "..", "migrations");

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`;

const U = {
  root: "00000000-0000-0000-0000-000000000001", // суперадмин
  admin: "00000000-0000-0000-0000-000000000002", // админ сервера
  leader: "00000000-0000-0000-0000-000000000003",
  deputy: "00000000-0000-0000-0000-000000000004",
  head: "00000000-0000-0000-0000-000000000005", // начальник PB
  other: "00000000-0000-0000-0000-000000000006", // лидер другой организации
  nobody: "00000000-0000-0000-0000-000000000007",
};

const CONFIG = {
  name: "LSPD",
  short: "LSPD",
  departments: [
    { id: "pb", name: "PB", color: "#4f8cff", mode: "points", pointPrice: 700 },
    { id: "cis", name: "CIS", color: "#14a58a", mode: "points" },
  ],
  positions: [{ id: "p1", name: "Офицер", multiplier: 130, fixedRate: 1000, cap: 5 }],
  actions: [{ id: "a1", code: "A-1", short: "Арест", name: "Арест", group: "PB", points: 2 }],
  methods: [{ id: "wire", name: "Электронно", commissionPct: 2.91 }],
  rules: { currency: "GTA$", pointPrice: 500, weeklyCap: 250000, rounding: { mode: "none", step: 1 }, remainder: "none", budget: 0, defaultMethodId: "wire" },
};

let db: PGlite;
let orgA = "";
let orgB = "";

/** Выполнить от имени пользователя (или анонимно). */
async function as<T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role;");
  }
}
/** Действие должно быть запрещено — и именно правами, а не ошибкой в запросе. SHOW_DENIALS=1 покажет причины. */
const fails = async (user: string | null, sql: string, params: unknown[] = []) => {
  const err = await as(user, sql, params).then(() => null, (e: Error) => e);
  if (process.env.SHOW_DENIALS) console.log("DENIED:", sql.slice(0, 60).replace(/\s+/g, " "), "→", err?.message);
  expect(err).toBeTruthy();
  expect(err!.message).not.toMatch(/syntax|does not exist|column|function .* does not exist/i);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  // Пользователи «входят через Discord» — профили создаёт триггер
  for (const [name, id] of Object.entries(U)) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name, provider_id: "d-" + name }]);
  }
  // Первый суперадмин назначается вручную SQL-запросом (см. HANDOVER.md)
  await db.query("insert into platform_roles (user_id, role) values ($1, 'superadmin')", [U.root]);
});

describe("профили и платформа", () => {
  it("профиль создаётся из данных Discord", async () => {
    const [p] = await as<{ username: string; discord_id: string }>(U.head, "select username, discord_id from profiles where id = $1", [U.head]);
    expect(p).toEqual({ username: "head", discord_id: "d-head" });
  });

  it("суперадмин выдаёт роль админа; не-суперадмин — нет", async () => {
    await as(U.root, "select set_platform_role($1, 'admin')", [U.admin]);
    await fails(U.admin, "select set_platform_role($1, 'admin')", [U.nobody]);
  });

  it("последнего суперадмина снять нельзя", async () => {
    await fails(U.root, "select set_platform_role($1, null)", [U.root]);
  });

  it("аноним читает только heartbeat", async () => {
    expect(await as(null, "select note from heartbeat")).toEqual([{ note: "ok" }]);
    await fails(null, "select * from employees");
  });
});

describe("организации и роли", () => {
  it("создаёт организацию только суперадмин", async () => {
    await fails(U.admin, "select create_organization('X','X',$1,'2026-09-21')", [CONFIG]);
    [{ create_organization: orgA }] = await as<{ create_organization: string }>(
      U.root, "select create_organization('LSPD','LSPD',$1,'2026-09-21')", [CONFIG]);
    [{ create_organization: orgB }] = await as<{ create_organization: string }>(
      U.root, "select create_organization('LSSD','LSSD',$1,'2026-09-21')", [CONFIG]);
    expect(orgA).toBeTruthy();
  });

  it("лидера приглашает админ; лидер — заместителя; заместитель — начальника", async () => {
    await fails(U.nobody, "select create_invite($1, 'head')", [orgA]);
    const [{ create_invite: tLeader }] = await as<{ create_invite: string }>(U.admin, "select create_invite($1, 'leader')", [orgA]);
    await as(U.leader, "select accept_invite($1)", [tLeader]);
    await fails(U.deputy, "select accept_invite($1)", [tLeader]); // одноразовое

    await fails(U.leader, "select create_invite($1, 'leader')", [orgA]); // не ниже своей
    const [{ create_invite: tDep }] = await as<{ create_invite: string }>(U.leader, "select create_invite($1, 'deputy')", [orgA]);
    await as(U.deputy, "select accept_invite($1)", [tDep]);

    await fails(U.deputy, "select create_invite($1, 'deputy')", [orgA]);
    const [{ create_invite: tHead }] = await as<{ create_invite: string }>(U.deputy, "select create_invite($1, 'head', '{pb}')", [orgA]);
    await as(U.head, "select accept_invite($1)", [tHead]);

    const [{ create_invite: tB }] = await as<{ create_invite: string }>(U.admin, "select create_invite($1, 'leader')", [orgB]);
    await as(U.other, "select accept_invite($1)", [tB]);

    const roles = await as<{ user_id: string; role: string }>(U.leader, "select user_id, role from memberships where org_id = $1 order by role", [orgA]);
    expect(roles.map((r) => r.role)).toEqual(["leader", "deputy", "head"]);
  });

  it("заместитель не может трогать лидера и других заместителей", async () => {
    await fails(U.deputy, "select set_member_role($1, $2, 'head')", [orgA, U.leader]);
    await fails(U.deputy, "select remove_member($1, $2)", [orgA, U.leader]);
    await fails(U.deputy, "select set_member_role($1, $2, 'deputy')", [orgA, U.head]);
    // а начальнику может поменять отделы
    await as(U.deputy, "select set_member_role($1, $2, 'head', '{pb}')", [orgA, U.head]);
  });

  it("лидер не может снять сам себя", async () => {
    await fails(U.leader, "select remove_member($1, $2)", [orgA, U.leader]);
  });
});

describe("данные недели и изоляция", () => {
  it("руководство заводит сотрудников; начальник и посторонние — нет", async () => {
    await as(U.deputy, `insert into employees (org_id, id, name, passport, dept_id, position_id) values
      ($1,'e1','PB One','100001','pb','p1'), ($1,'e2','CIS One','100002','cis','p1')`, [orgA]);
    await fails(U.head, "insert into employees (org_id, id, name, dept_id, position_id) values ($1,'e3','X','pb','p1')", [orgA]);
    await fails(U.other, "insert into employees (org_id, id, name, dept_id, position_id) values ($1,'e4','X','pb','p1')", [orgA]);
    await as(U.other, "insert into employees (org_id, id, name, dept_id, position_id) values ($1,'b1','LSSD One','pb','p1')", [orgB]);
  });

  it("LSSD не видит ничего из LSPD, и наоборот", async () => {
    expect(await as(U.other, "select id from employees where org_id = $1", [orgA])).toEqual([]);
    expect(await as(U.other, "select id from organizations where id = $1", [orgA])).toEqual([]);
    expect(await as(U.leader, "select id from employees where org_id = $1", [orgB])).toEqual([]);
    const mine = await as<{ short: string }>(U.other, "select short from my_orgs()");
    expect(mine.map((o) => o.short)).toEqual(["LSSD"]);
  });

  it("начальник видит только сотрудников своего отдела и вносит только им", async () => {
    expect(await as(U.head, "select id from employees where org_id = $1", [orgA])).toEqual([{ id: "e1" }]);
    await as(U.head, "insert into entry_inputs (org_id, employee_id, counts) values ($1, 'e1', '{\"a1\": 3}')", [orgA]);
    await as(U.head, "update entry_inputs set counts = '{\"a1\": 4}' where org_id = $1 and employee_id = 'e1'", [orgA]);
    await fails(U.head, "insert into entry_inputs (org_id, employee_id, counts) values ($1, 'e2', '{\"a1\": 9}')", [orgA]);
  });

  it("начальник не получает денег: ни выплат, ни цены балла, ни ставок", async () => {
    await as(U.leader, "insert into entry_payouts (org_id, employee_id, method_id, paid, paid_amount) values ($1, 'e1', 'wire', true, 1234)", [orgA]);
    expect(await as(U.head, "select * from entry_payouts where org_id = $1", [orgA])).toEqual([]);
    await fails(U.head, "insert into entry_payouts (org_id, employee_id, paid) values ($1, 'e1', false)", [orgA]);
    expect(await as(U.head, "select id from organizations where id = $1", [orgA])).toEqual([]);
    expect(await as(U.head, "select * from closed_weeks where org_id = $1", [orgA])).toEqual([]);
    expect(await as(U.head, "select * from audit_log where org_id = $1", [orgA])).toEqual([]);

    const [o] = await as<{ role: string; dept_ids: string[]; config: typeof CONFIG }>(U.head, "select role, dept_ids, config from my_orgs()");
    expect(o.role).toBe("head");
    expect(o.dept_ids).toEqual(["pb"]);
    const text = JSON.stringify(o.config);
    expect(o.config.rules.pointPrice).toBe(0);
    expect(o.config.rules.weeklyCap).toBeNull();
    expect(o.config.methods).toEqual([]);
    expect(text).not.toContain("700"); // цена балла отдела
    expect(text).not.toContain("fixedRate");
    expect(text).not.toContain("2.91");
    expect(o.config.actions[0].points).toBe(2); // баллы за действие видны
  });

  it("лидер видит полные настройки, меняет их; заместитель — нет", async () => {
    const [o] = await as<{ config: typeof CONFIG }>(U.leader, "select config from my_orgs()");
    expect(o.config.rules.pointPrice).toBe(500);
    await as(U.leader, "select update_org($1, 'LSPD', 'LSPD', $2)", [orgA, { ...CONFIG, rules: { ...CONFIG.rules, pointPrice: 600 } }]);
    await fails(U.deputy, "select update_org($1, 'LSPD', 'LSPD', $2)", [orgA, CONFIG]);
  });

  it("админ читает всё, но не пишет данные недели", async () => {
    expect((await as(U.admin, "select id from employees where org_id = $1", [orgA])).length).toBe(2);
    expect((await as(U.admin, "select * from entry_payouts where org_id = $1", [orgA])).length).toBe(1);
    await fails(U.admin, "insert into entry_payouts (org_id, employee_id) values ($1, 'e2')", [orgA]);
    expect((await as<{ short: string }>(U.admin, "select short from my_orgs()")).map((x) => x.short)).toEqual(["LSPD", "LSSD"]);
  });

  it("админ назначает лидера: прежний лидер становится заместителем", async () => {
    await as(U.admin, "select set_member_role($1, $2, 'leader')", [orgA, U.deputy]);
    const roles = await as<{ user_id: string; role: string }>(U.admin, "select user_id, role from memberships where org_id = $1", [orgA]);
    expect(roles.find((r) => r.user_id === U.deputy)?.role).toBe("leader");
    expect(roles.find((r) => r.user_id === U.leader)?.role).toBe("deputy");
    // вернём как было: новый лидер передаёт роль обратно
    await as(U.deputy, "select set_member_role($1, $2, 'leader')", [orgA, U.leader]);
    const back = await as<{ user_id: string; role: string }>(U.admin, "select user_id, role from memberships where org_id = $1", [orgA]);
    expect(back.find((r) => r.user_id === U.leader)?.role).toBe("leader");
    expect(back.find((r) => r.user_id === U.deputy)?.role).toBe("deputy");
  });
});

describe("закрытие недели", () => {
  it("начальник закрыть не может; руководство — да; снимок полный", async () => {
    await fails(U.head, "select close_week($1)", [orgA]);
    const [{ close_week: weekId }] = await as<{ close_week: string }>(U.deputy, "select close_week($1)", [orgA]);
    const [w] = await as<{ start: string; members: { id: string }[]; entries: Record<string, { counts: Record<string, number>; paid: boolean; paidAmount: number }> }>(
      U.leader, "select start::text, members, entries from closed_weeks where id = $1", [weekId]);
    expect(w.start).toBe("2026-09-21");
    expect(w.members.map((m) => m.id).sort()).toEqual(["e1", "e2"]);
    expect(w.entries.e1.counts).toEqual({ a1: 4 });
    expect(w.entries.e1.paid).toBe(true);
    expect(w.entries.e1.paidAmount).toBe(1234);

    // новая неделя: ввод пуст, выплата сброшена, способ сохранён
    expect(await as(U.leader, "select * from entry_inputs where org_id = $1", [orgA])).toEqual([]);
    const [p] = await as<{ method_id: string; paid: boolean }>(U.leader, "select method_id, paid from entry_payouts where org_id = $1", [orgA]);
    expect(p).toEqual({ method_id: "wire", paid: false });
    const [o] = await as<{ current_start: string }>(U.leader, "select current_start::text from my_orgs()");
    expect(o.current_start).toBe("2026-09-28");
  });

  it("открыть неделю из архива может только админ — данные возвращаются", async () => {
    await fails(U.leader, "select reopen_last_week($1)", [orgA]);
    await fails(U.deputy, "select reopen_last_week($1)", [orgA]);
    expect(await as(U.leader, "select id from closed_weeks where org_id = $1", [orgA])).toHaveLength(1);
    await as(U.admin, "select reopen_last_week($1)", [orgA]);
    const [i] = await as<{ counts: Record<string, number> }>(U.leader, "select counts from entry_inputs where org_id = $1 and employee_id = 'e1'", [orgA]);
    expect(i.counts).toEqual({ a1: 4 });
    expect(await as(U.leader, "select * from closed_weeks where org_id = $1", [orgA])).toEqual([]);
  });

  it("всё попало в журнал, с автором", async () => {
    const log = await as<{ action: string; user_id: string }>(U.leader, "select action, user_id from audit_log where org_id = $1 order by id", [orgA]);
    const actions = log.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["org.create", "employees.insert", "entry_inputs.update", "week.close", "week.reopen"]));
    expect(log.find((l) => l.action === "entry_inputs.update")?.user_id).toBe(U.head);
  });
});

describe("загрузка данных (мастер и перенос из браузера)", () => {
  it("суперадмин загружает сотрудников, неделю и архив одной транзакцией; лидер другой организации — нет", async () => {
    const [{ create_organization: org }] = await as<{ create_organization: string }>(
      U.root, "select create_organization('Import','IMP',$1,'2026-10-05')", [CONFIG]);
    const employees = [{ id: "x1", name: "Imported", passport: "1", deptId: "pb", positionId: "p1", active: true }];
    const entries = { x1: { counts: { a1: 5 }, adjustments: [], paid: true, methodId: "wire", paidAmount: 10 } };
    const weeks = [{ start: "2026-09-28", closedAt: "2026-10-05T10:00:00Z", config: CONFIG, members: employees, entries }];
    await fails(U.other, "select seed_organization($1,$2,$3,$4)", [org, employees, entries, weeks]);
    await as(U.root, "select seed_organization($1,$2,$3,$4)", [org, employees, entries, weeks]);
    const [i] = await as<{ counts: Record<string, number> }>(U.admin, "select counts from entry_inputs where org_id = $1", [org]);
    expect(i.counts).toEqual({ a1: 5 });
    const [p] = await as<{ paid: boolean; method_id: string }>(U.admin, "select paid, method_id from entry_payouts where org_id = $1", [org]);
    expect(p).toEqual({ paid: true, method_id: "wire" });
    const w = await as<{ start: string }>(U.admin, "select start::text from closed_weeks where org_id = $1", [org]);
    expect(w).toEqual([{ start: "2026-09-28" }]);
  });
});

describe("посторонние (регрессия: NULL в проверке роли пропускал любого)", () => {
  it("лидер чужой организации и человек без организации ничего не могут в LSPD", async () => {
    for (const u of [U.other, U.nobody]) {
      await fails(u, "select update_org($1, 'HACK', 'HACK', $2)", [orgA, CONFIG]);
      await fails(u, "select set_member_role($1, $2, 'leader')", [orgA, u]);
      await fails(u, "select set_member_role($1, $2, 'leader')", [orgA, U.head]);
      await fails(u, "select seed_organization($1, '[]'::jsonb)", [orgA]);
      await fails(u, "select close_week($1)", [orgA]);
      await fails(u, "select reopen_last_week($1)", [orgA]);
      await fails(u, "select set_week_start($1, '2030-01-07')", [orgA]);
      await fails(u, "select create_invite($1, 'head')", [orgA]);
      await fails(u, "select remove_member($1, $2)", [orgA, U.head]);
      expect(await as(u, "select * from memberships where org_id = $1", [orgA])).toEqual([]);
    }
    const [o] = await as<{ name: string }>(U.admin, "select name from organizations where id = $1", [orgA]);
    expect(o.name).toBe("LSPD");
  });
});

describe("публичная ссылка на итог недели", () => {
  const payload = { orgName: "LSPD", rows: [{ name: "PB One", net: 1000 }] };
  let token = "";

  it("публикует только руководство; начальник и посторонние — нет", async () => {
    await fails(U.head, "select publish_week($1, '2026-09-21', $2)", [orgA, payload]);
    await fails(U.other, "select publish_week($1, '2026-09-21', $2)", [orgA, payload]);
    await fails(null, "select publish_week($1, '2026-09-21', $2)", [orgA, payload]);
    [{ publish_week: token }] = await as<{ publish_week: string }>(U.deputy, "select publish_week($1, '2026-09-21', $2)", [orgA, payload]);
    expect(token).toHaveLength(32);
  });

  it("по ссылке без входа видна только опубликованная таблица", async () => {
    const [{ get_public_week: w }] = await as<{ get_public_week: { payload: typeof payload; weekStart: string } }>(null, "select get_public_week($1)", [token]);
    expect(w.payload).toEqual(payload);
    expect(w.weekStart).toBe("2026-09-21");
    await fails(null, "select * from public_links");
    expect(await as(U.head, "select * from public_links")).toEqual([]);
    const [{ get_public_week: bad }] = await as<{ get_public_week: unknown }>(null, "select get_public_week('nope')");
    expect(bad).toBeNull();
  });

  it("повторная публикация обновляет ту же ссылку", async () => {
    const [{ publish_week: again }] = await as<{ publish_week: string }>(U.leader, "select publish_week($1, '2026-09-21', $2)", [orgA, { ...payload, v: 2 }]);
    expect(again).toBe(token);
  });

  it("отозванная ссылка перестаёт открываться", async () => {
    await fails(U.head, "select revoke_public_link($1, '2026-09-21')", [orgA]);
    await as(U.leader, "select revoke_public_link($1, '2026-09-21')", [orgA]);
    const [{ get_public_week: w }] = await as<{ get_public_week: unknown }>(null, "select get_public_week($1)", [token]);
    expect(w).toBeNull();
  });
});

describe("оформление организации", () => {
  const branding = { theme: "gold", emblem: "data:image/webp;base64,AAAA" };

  it("меняет лидер и суперадмин; заместитель, начальник и админ — нет", async () => {
    await fails(U.deputy, "select update_branding($1, $2)", [orgA, branding]);
    await fails(U.head, "select update_branding($1, $2)", [orgA, branding]);
    await fails(U.admin, "select update_branding($1, $2)", [orgA, branding]);
    await fails(U.other, "select update_branding($1, $2)", [orgA, branding]);
    await fails(U.leader, "select update_branding($1, $2)", [orgA, { emblem: "javascript:alert(1)" }]);
    await as(U.leader, "select update_branding($1, $2)", [orgA, branding]);
    await as(U.root, "select update_branding($1, $2)", [orgA, branding]);
  });

  it("оформление видят все участники, включая начальника", async () => {
    const [o] = await as<{ branding: typeof branding }>(U.head, "select branding from my_orgs() where id = $1", [orgA]);
    expect(o.branding).toEqual(branding);
  });
});

describe("отчёт губернатору", () => {
  const data = { addressee: "Губернатору", lines: [{ text: "Было выписано {n} штрафов", value: "307" }] };

  it("пишет руководство (лидер и заместители); начальник и посторонние — нет", async () => {
    const ins = "insert into week_reports (org_id, week_start, data) values ($1, '2026-09-21', $2)";
    await fails(U.head, ins, [orgA, data]);
    await fails(U.other, ins, [orgA, data]);
    // сразу «сданным» руководство отчёт не создаст
    await fails(U.leader, "insert into week_reports (org_id, week_start, data, submitted_at) values ($1, '2026-09-14', $2, now())", [orgA, data]);
    await as(U.deputy, ins, [orgA, data]);
    await as(U.leader, "update week_reports set data = $2 where org_id = $1", [orgA, { ...data, v: 2 }]);
  });

  it("читают руководство и админы; начальник и посторонние не видят", async () => {
    expect(await as(U.head, "select * from week_reports")).toEqual([]);
    expect(await as(U.other, "select * from week_reports")).toEqual([]);
    expect(await as(U.admin, "select week_start from week_reports where org_id = $1", [orgA])).toHaveLength(1);
    expect(await as(U.deputy, "select week_start from week_reports where org_id = $1", [orgA])).toHaveLength(1);
    // «тихий» update начальника ничего не меняет
    await as(U.head, "update week_reports set data = '{}' where org_id = $1", [orgA]);
    const [r] = await as<{ data: { v: number } }>(U.leader, "select data from week_reports where org_id = $1", [orgA]);
    expect(r.data.v).toBe(2);
  });

  it("публичная ссылка на отчёт: публикует руководство, рядом с итогом недели той же даты", async () => {
    await fails(U.head, "select publish_week($1, '2026-09-21', $2, 'report')", [orgA, data]);
    await fails(U.other, "select publish_week($1, '2026-09-21', $2, 'report')", [orgA, data]);
    const [{ publish_week: rep }] = await as<{ publish_week: string }>(U.deputy, "select publish_week($1, '2026-09-21', $2, 'report')", [orgA, data]);
    const [{ publish_week: week }] = await as<{ publish_week: string }>(U.deputy, "select publish_week($1, '2026-09-21', $2)", [orgA, { rows: [] }]);
    expect(rep).not.toBe(week);
    const [{ get_public_week: w }] = await as<{ get_public_week: { kind: string; payload: unknown; branding: { theme: string } } }>(null, "select get_public_week($1)", [rep]);
    expect(w.kind).toBe("report");
    expect(w.payload).toEqual(data);
    expect(w.branding.theme).toBe("gold");
    // начальник не видит ссылку на отчёт и не может её отозвать; заместитель — может
    expect(await as(U.head, "select token from public_links where kind = 'report'")).toEqual([]);
    await fails(U.head, "select revoke_public_link($1, '2026-09-21', 'report')", [orgA]);
    expect(await as(U.deputy, "select token from public_links where kind = 'report'")).toHaveLength(1);
    await as(U.deputy, "select revoke_public_link($1, '2026-09-21', 'report')", [orgA]);
    const [{ get_public_week: gone }] = await as<{ get_public_week: unknown }>(null, "select get_public_week($1)", [rep]);
    expect(gone).toBeNull();
  });
});

describe("архив отчётов под защитой", () => {
  const data = { addressee: "Губернатору", lines: [] };
  const payload = { start: "2026-10-05", report: { fake: true } };

  it("сдать отчёт может руководство; начальник и посторонние — нет", async () => {
    await as(U.deputy, "insert into week_reports (org_id, week_start, data) values ($1, '2026-10-05', $2)", [orgA, data]);
    await fails(U.head, "select submit_report($1, '2026-10-05')", [orgA]);
    await fails(U.other, "select submit_report($1, '2026-10-05')", [orgA]);
    await as(U.deputy, "select submit_report($1, '2026-10-05')", [orgA]);
    await fails(U.leader, "select submit_report($1, '2026-10-05')", [orgA]); // уже сдан
    const [r] = await as<{ submitted_by: string }>(U.leader, "select submitted_by from week_reports where org_id = $1 and week_start = '2026-10-05'", [orgA]);
    expect(r.submitted_by).toBe(U.deputy);
  });

  it("сданный отчёт лидер и заместитель не меняют, не удаляют и не возвращают в черновик", async () => {
    for (const u of [U.leader, U.deputy]) {
      await fails(u, "insert into week_reports (org_id, week_start, data) values ($1, '2026-10-05', '{}') on conflict (org_id, week_start) do update set data = excluded.data", [orgA]);
      await as(u, "update week_reports set data = '{}', submitted_at = null where org_id = $1 and week_start = '2026-10-05'", [orgA]);
      await as(u, "delete from week_reports where org_id = $1 and week_start = '2026-10-05'", [orgA]);
      await fails(u, "select return_report($1, '2026-10-05')", [orgA]);
    }
    const [r] = await as<{ data: typeof data; submitted: boolean }>(U.leader, "select data, submitted_at is not null as submitted from week_reports where org_id = $1 and week_start = '2026-10-05'", [orgA]);
    expect(r).toEqual({ data, submitted: true });
  });

  it("ссылка на сданный отчёт показывает сданное, а не присланный снимок", async () => {
    const [{ publish_week: t }] = await as<{ publish_week: string }>(U.leader, "select publish_week($1, '2026-10-05', $2, 'report')", [orgA, payload]);
    const [{ get_public_week: w }] = await as<{ get_public_week: { payload: { start: string; report: unknown } } }>(null, "select get_public_week($1)", [t]);
    expect(w.payload).toEqual({ start: "2026-10-05", report: data });
  });

  it("админ сервера и суперадмин правят, возвращают и удаляют сданный отчёт", async () => {
    await as(U.admin, "update week_reports set data = $2 where org_id = $1 and week_start = '2026-10-05'", [orgA, { ...data, fixed: true }]);
    await as(U.admin, "select return_report($1, '2026-10-05')", [orgA]);
    await as(U.leader, "update week_reports set data = $2 where org_id = $1 and week_start = '2026-10-05'", [orgA, data]); // снова черновик
    await as(U.leader, "select submit_report($1, '2026-10-05')", [orgA]);
    await as(U.root, "delete from week_reports where org_id = $1 and week_start = '2026-10-05'", [orgA]);
    expect(await as(U.leader, "select * from week_reports where org_id = $1 and week_start = '2026-10-05'", [orgA])).toEqual([]);
    const log = await as<{ action: string }>(U.leader, "select action from audit_log where org_id = $1", [orgA]);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["report.submit", "report.return"]));
  });
});

describe("доступ заместителя к настройкам", () => {
  const cfg = { ...CONFIG, rules: { ...CONFIG.rules, pointPrice: 650 } };
  const canSettings = async (u: string) =>
    (await as<{ can_settings: boolean }>(u, "select can_settings from my_orgs() where id = $1", [orgA]))[0]?.can_settings;

  it("по умолчанию заместитель настройки не меняет", async () => {
    expect(await canSettings(U.deputy)).toBe(false);
    expect(await canSettings(U.leader)).toBe(true);
    await fails(U.deputy, "select update_org($1, 'LSPD', 'LSPD', $2)", [orgA, cfg]);
  });

  it("выдаёт только лидер и только заместителю; сам себе заместитель не выдаст", async () => {
    await fails(U.deputy, "select set_settings_access($1, $2, true)", [orgA, U.deputy]);
    await fails(U.head, "select set_settings_access($1, $2, true)", [orgA, U.head]);
    await fails(U.admin, "select set_settings_access($1, $2, true)", [orgA, U.deputy]);
    await fails(U.leader, "select set_settings_access($1, $2, true)", [orgA, U.head]);
    await fails(U.deputy, "update memberships set can_settings = true where user_id = $1", [U.deputy]);
    expect(await canSettings(U.deputy)).toBe(false);
  });

  it("с доступом заместитель меняет настройки, но не оформление", async () => {
    await as(U.leader, "select set_settings_access($1, $2, true)", [orgA, U.deputy]);
    expect(await canSettings(U.deputy)).toBe(true);
    await as(U.deputy, "select update_org($1, 'LSPD', 'LSPD', $2)", [orgA, cfg]);
    const [o] = await as<{ config: typeof CONFIG }>(U.leader, "select config from my_orgs() where id = $1", [orgA]);
    expect(o.config.rules.pointPrice).toBe(650);
    await fails(U.deputy, "select update_branding($1, $2)", [orgA, { theme: "x" }]);
  });

  it("смена роли сбрасывает доступ; лидер может забрать его в любой момент", async () => {
    await as(U.leader, "select set_member_role($1, $2, 'head', $3)", [orgA, U.deputy, ["pb"]]);
    await as(U.leader, "select set_member_role($1, $2, 'deputy')", [orgA, U.deputy]);
    expect(await canSettings(U.deputy)).toBe(false);
    await as(U.leader, "select set_settings_access($1, $2, true)", [orgA, U.deputy]);
    await as(U.leader, "select set_settings_access($1, $2, false)", [orgA, U.deputy]);
    await fails(U.deputy, "select update_org($1, 'LSPD', 'LSPD', $2)", [orgA, cfg]);
  });
});

describe("проверка отчёта о премиях", () => {
  const W = "2026-11-02";
  const review = async (u: string) =>
    (await as<{ status: string; external: boolean; comment: string | null; total: string }>(
      u, "select status, external, comment, total::text from payout_reviews where org_id = $1 and week_start = $2", [orgA, W]))[0];

  it("отправляет руководство; начальник и посторонние — нет", async () => {
    await fails(U.head, "select submit_payout_report($1, $2, 1000, 2)", [orgA, W]);
    await fails(U.other, "select submit_payout_report($1, $2, 1000, 2)", [orgA, W]);
    await as(U.deputy, "select submit_payout_report($1, $2, 1000, 2)", [orgA, W]);
    expect(await review(U.leader)).toMatchObject({ status: "submitted", total: "1000" });
  });

  it("видят руководство и админы; начальник и посторонние — нет", async () => {
    expect(await review(U.admin)).toBeTruthy();
    expect(await review(U.head)).toBeUndefined();
    expect(await review(U.other)).toBeUndefined();
    await fails(U.leader, "update payout_reviews set status = 'approved' where org_id = $1", [orgA]);
  });

  it("решают только админы сервера; вернуть — только с комментарием", async () => {
    await fails(U.leader, "select review_payout_report($1, $2, true)", [orgA, W]);
    await fails(U.admin, "select review_payout_report($1, $2, false, '  ')", [orgA, W]);
    await as(U.admin, "select review_payout_report($1, $2, false, 'Проверьте Арест у PB')", [orgA, W]);
    expect(await review(U.leader)).toMatchObject({ status: "returned", comment: "Проверьте Арест у PB" });
    await as(U.leader, "select submit_payout_report($1, $2, 1200, 2)", [orgA, W]);
    expect(await review(U.leader)).toMatchObject({ status: "submitted", comment: null, total: "1200" });
    await as(U.root, "select review_payout_report($1, $2, true)", [orgA, W]);
    expect(await review(U.leader)).toMatchObject({ status: "approved", external: false });
    await fails(U.admin, "select review_payout_report($1, '2030-01-07', true)", [orgA]);
  });

  it("одобрено вне приложения: отмечает руководство, видно, что не админ", async () => {
    await fails(U.head, "select mark_payout_approved($1, '2026-11-09', 500, 1, 'форум')", [orgA]);
    await as(U.leader, "select mark_payout_approved($1, '2026-11-09', 500, 1, 'одобрено на форуме')", [orgA]);
    const [r] = await as<{ status: string; external: boolean; comment: string }>(
      U.admin, "select status, external, comment from payout_reviews where org_id = $1 and week_start = '2026-11-09'", [orgA]);
    expect(r).toEqual({ status: "approved", external: true, comment: "одобрено на форуме" });
  });
});

describe("удаление организации", () => {
  it("только суперадмин и только с точным названием", async () => {
    const [{ create_organization: org }] = await as<{ create_organization: string }>(U.root, "select create_organization('Удалить меня','DEL',$1,'2026-10-05')", [CONFIG]);
    await fails(U.admin, "select delete_organization($1, 'Удалить меня')", [org]);
    await fails(U.root, "select delete_organization($1, 'Удалить')", [org]);
    await as(U.root, "select delete_organization($1, 'Удалить меня')", [org]);
    expect(await as(U.admin, "select id from organizations where id = $1", [org])).toEqual([]);
  });
});
