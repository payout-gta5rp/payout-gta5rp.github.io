import { Copy, FileSpreadsheet, Layers, ReceiptText, Search, Sigma, Users, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { EmployeeDrawer } from "@/components/EmployeeDrawer";
import { PublishLink } from "@/components/PublishLink";
import { ReviewPanel } from "@/components/ReviewPanel";
import { Avatar, Button, Card, Empty, Input, mix } from "@/components/ui";
import { downloadCurrentReport } from "@/export/report";
import { groupByDept, useCurrentCalc } from "@/hooks";
import { cn, money, period } from "@/lib/format";
import { buildPublicPayload } from "@/lib/publicWeek";
import { useStore } from "@/store";
import { useUi } from "@/uiStore";

const copy = (text: string, ok: string) => {
  navigator.clipboard?.writeText(text);
  toast.success(ok);
};

/** Плитка показателя: иконка в рамке, подпись и число. */
function Kpi({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5 sm:px-3.5 sm:py-3">
      <div className="hidden size-10 shrink-0 place-items-center sm:grid rounded-xl border border-white/[0.08] bg-white/[0.04] text-fg-2">{icon}</div>
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-muted">{label}</div>
        <div className="num text-[20px] leading-tight font-semibold tracking-tight">{value}</div>
        {sub && <div className="truncate text-[11px] text-faint">{sub}</div>}
      </div>
    </div>
  );
}

/** Отчёт о премиях за неделю: кому и сколько начислено. Здесь нет выдачи — она на странице «Выдача». */
export function PremiumReportPage() {
  const config = useStore((s) => s.config);
  const employees = useStore((s) => s.employees);
  const entries = useStore((s) => s.current.entries);
  const start = useStore((s) => s.current.start);
  const calc = useCurrentCalc();
  const access = useAccess();
  const setUi = useUi((s) => s.set);
  const [q, setQ] = useState("");
  const [dept, setDept] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<string | null>(null);
  const cur = config.rules.currency;
  const t = calc.totals;
  const showPoints = t.points > 0;

  /** Отделы, где есть начисления, — с сотрудниками, у которых премия больше нуля. */
  const groups = useMemo(
    () =>
      groupByDept(config.departments, employees, config.positions.map((p) => p.id))
        .map((g) => ({ ...g, employees: g.employees.filter((e) => (calc.lines[e.id]?.gross ?? 0) > 0) }))
        .filter((g) => g.employees.length),
    [config, employees, calc],
  );
  const activeDept = groups.some((g) => g.dept.id === dept) ? dept : null;

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return groups
      .filter((g) => !activeDept || g.dept.id === activeDept)
      .flatMap((g) => g.employees.map((e) => ({ e, g })))
      .filter(({ e }) => !query || (e.name + " " + e.passport).toLowerCase().includes(query));
  }, [groups, activeDept, q]);
  const maxGross = Math.max(1, ...rows.map(({ e }) => calc.lines[e.id].gross));
  const shown = rows.reduce((s, { e }) => s + calc.lines[e.id].gross, 0);
  const shownPoints = rows.reduce((s, { e }) => s + calc.lines[e.id].points, 0);

  const adminText = useMemo(() => {
    const head = `${config.name} · ${period(start)}. Начислено ${t.members} сотр.: ${money(t.gross, cur)}${showPoints ? `, баллов — ${t.points.toLocaleString("ru-RU")}` : ""}.`;
    const lines = groups.map((g) => `— ${g.dept.name}: ${calc.depts[g.dept.id].members} чел., ${money(calc.depts[g.dept.id].gross, cur)}`);
    return [head, ...lines].join("\n");
  }, [config.name, start, t, cur, showPoints, groups, calc]);

  return (
    <div>
      {/* Заголовок */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.16em] text-accent uppercase">Премии · {config.short || config.name}</div>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight">Отчёт о премиях</h1>
          <div className="mt-1 flex items-center gap-2 text-sm text-muted">
            <span className="num rounded-lg border whitespace-nowrap border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-fg-2">{period(start)}</span>
            кому и сколько начислено · выдача — в разделе «Выдача»
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PublishLink start={start} closed={false} build={() => buildPublicPayload(config, employees, entries, start, false)} />
          <Button onClick={() => toast.promise(downloadCurrentReport(), { loading: "Готовлю отчёт…", success: "Отчёт .xlsx скачан", error: "Не получилось" })}>
            <FileSpreadsheet size={16} className="text-good" /> Отчёт .xlsx
          </Button>
          {access.closeWeek && (
            <Button variant="primary" onClick={() => setUi({ closeWeek: true })}>
              Закрыть неделю
            </Button>
          )}
        </div>
      </div>

      {/* Итоги недели */}
      <section className="relative mb-5 overflow-hidden rounded-[22px] border border-white/[0.07] bg-ink-900/70">
        <div className="pointer-events-none absolute -top-24 -left-16 size-72 rounded-full bg-result/15 blur-3xl" />
        <div className="pointer-events-none absolute -right-20 -bottom-28 size-72 rounded-full bg-accent/15 blur-3xl" />

        <div className="relative grid gap-5 p-5 sm:p-6 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">Фонд премий</div>
            <div className="num mt-1 flex items-baseline gap-2">
              <span className="text-[44px] leading-none font-semibold tracking-tight text-result sm:text-[52px]">{money(t.gross)}</span>
              <span className="text-lg font-medium text-muted">{cur}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 lg:w-[600px]">
            <Kpi icon={<Users size={18} />} label="Сотрудников" value={t.members} sub={`из ${employees.length} в составе`} />
            <Kpi icon={<Sigma size={18} />} label="Баллы" value={showPoints ? t.points.toLocaleString("ru-RU") : "—"} sub="за неделю" />
            <Kpi icon={<Layers size={18} />} label="Отделов" value={groups.length} sub="с начислениями" />
          </div>
        </div>

        {groups.length > 0 && (
          <div className="relative px-5 pb-5 sm:px-6">
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-white/[0.04]">
              {groups.map((g) => (
                <div
                  key={g.dept.id}
                  title={g.dept.name}
                  className="h-full transition-opacity first:rounded-l-full last:rounded-r-full"
                  style={{
                    width: `${(calc.depts[g.dept.id].gross / Math.max(1, t.gross)) * 100}%`,
                    background: g.dept.color,
                    opacity: activeDept && activeDept !== g.dept.id ? 0.25 : 1,
                  }}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {groups.map((g) => {
                const d = calc.depts[g.dept.id];
                const on = activeDept === g.dept.id;
                return (
                  <button
                    key={g.dept.id}
                    onClick={() => setDept(on ? null : g.dept.id)}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-left text-[13px] transition",
                      on ? "text-fg" : "border-white/[0.06] bg-white/[0.02] text-fg-2 hover:bg-white/[0.05]",
                    )}
                    style={on ? { borderColor: mix(g.dept.color, 55), background: mix(g.dept.color, 14) } : undefined}
                  >
                    <span className="size-2.5 rounded-full" style={{ background: g.dept.color }} />
                    <span className="font-medium">{g.dept.name}</span>
                    <span className="num text-muted">
                      {money(d.gross)} · {Math.round((d.gross / Math.max(1, t.gross)) * 100)}%
                    </span>
                    {on && <X size={13} className="text-muted" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <ReviewPanel start={start} total={t.gross} members={t.members} />
      </section>

      {/* Список премий */}
      {!groups.length ? (
        <Card>
          <Empty
            icon={<ReceiptText size={24} />}
            title="Пока ничего не начислено"
            text="Начисления появятся, как только на экране «Ввод недели» будут внесены действия или заданы ставки."
          />
        </Card>
      ) : (
        <Card className="mb-5 overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-3 sm:px-5">
            <div className="font-semibold">Премии</div>
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-fg-2">{rows.length}</span>
            {activeDept && (
              <button onClick={() => setDept(null)} className="flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-fg">
                только {groups.find((g) => g.dept.id === activeDept)?.dept.name} <X size={12} />
              </button>
            )}
            <div className="relative ml-auto w-full sm:w-64">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
              <Input className="pl-9" placeholder="Имя или паспорт" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {!rows.length ? (
            <Empty icon={<Search size={22} />} title="Никто не подходит под поиск" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-medium tracking-wider text-muted uppercase">
                    <th className="px-5 py-2.5 font-medium">Сотрудник</th>
                    <th className="px-2 py-2.5 font-medium">Отдел</th>
                    <th className="px-2 py-2.5 font-medium">Паспорт</th>
                    {showPoints && <th className="px-2 py-2.5 text-right font-medium">Баллы</th>}
                    <th className="w-[230px] px-5 py-2.5 text-right font-medium">Премия</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ e, g }) => {
                    const l = calc.lines[e.id];
                    const pos = config.positions.find((p) => p.id === e.positionId);
                    return (
                      <tr key={e.id} className="group border-t border-white/[0.04] transition hover:bg-white/[0.025]">
                        <td className="px-5 py-2.5">
                          <button onClick={() => setDrawer(e.id)} className="flex cursor-pointer items-center gap-3 text-left">
                            <Avatar name={e.name} color={g.dept.color} size={34} />
                            <div>
                              <div className="font-medium decoration-white/30 underline-offset-2 group-hover:underline">{e.name}</div>
                              <div className="text-[11px] text-muted">
                                {pos?.name}
                                {l.capped && <span className="ml-1.5 text-warn">· упёрся в лимит</span>}
                                {l.adjustments !== 0 && (
                                  <span className="ml-1.5 text-accent-2">
                                    · корректировка {l.adjustments > 0 ? "+" : ""}
                                    {money(l.adjustments)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="px-2">
                          <span className="inline-flex items-center gap-2 text-fg-2">
                            <span className="size-2 rounded-full" style={{ background: g.dept.color }} />
                            {g.dept.name}
                          </span>
                        </td>
                        <td className="px-2">
                          {e.passport ? (
                            <button
                              onClick={() => copy(e.passport, `Паспорт ${e.passport} скопирован`)}
                              className="group/p inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[13px] text-fg-2 hover:bg-white/[0.05]"
                            >
                              {e.passport}
                              <Copy size={12} className="opacity-0 transition group-hover/p:opacity-60" />
                            </button>
                          ) : (
                            <span className="px-2 text-[13px] text-bad">нет паспорта</span>
                          )}
                        </td>
                        {showPoints && <td className="num px-2 text-right font-mono text-fg-2">{l.points || "—"}</td>}
                        <td className="px-5">
                          <div className="flex items-center justify-end gap-3">
                            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.05] sm:block">
                              <div className="h-full rounded-full" style={{ width: `${(l.gross / maxGross) * 100}%`, background: g.dept.color }} />
                            </div>
                            <span className="num min-w-[96px] text-right font-mono text-[15px] font-semibold">{money(l.gross)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-white/[0.08] bg-white/[0.02]">
                    <td className="px-5 py-3 font-semibold" colSpan={3}>
                      Итого{rows.length !== t.members && <span className="ml-2 text-xs font-normal text-muted">по отобранным</span>}
                    </td>
                    {showPoints && <td className="num px-2 text-right font-mono font-semibold">{shownPoints.toLocaleString("ru-RU")}</td>}
                    <td className="num px-5 text-right font-mono text-[15px] font-semibold text-result">{money(shown, cur)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Текст для администрации */}
      {groups.length > 0 && (
        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-3">
            <div>
              <div className="font-semibold">Текст для администрации</div>
              <div className="text-xs text-muted">Собирается из тех же цифр, что и таблица. Можно вставить на форум или в Discord.</div>
            </div>
            <Button className="ml-auto" onClick={() => copy(adminText, "Текст скопирован")}>
              <Copy size={15} /> Копировать
            </Button>
          </div>
          <pre className="rounded-xl border border-white/[0.06] bg-black/20 px-4 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-fg-2">
            {adminText}
          </pre>
        </Card>
      )}
      <EmployeeDrawer id={drawer} onClose={() => setDrawer(null)} />
    </div>
  );
}
