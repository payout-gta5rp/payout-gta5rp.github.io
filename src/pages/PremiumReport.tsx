import { Copy, FileSpreadsheet, ReceiptText, Sigma, Users, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { EmployeeDrawer } from "@/components/EmployeeDrawer";
import { PublishLink } from "@/components/PublishLink";
import { ReviewPanel } from "@/components/ReviewPanel";
import { Avatar, Badge, Button, Card, Dot, Empty, Input, PageHeader, Stat } from "@/components/ui";
import { downloadCurrentReport } from "@/export/report";
import { groupByDept, useCurrentCalc } from "@/hooks";
import { money, period } from "@/lib/format";
import { buildPublicPayload } from "@/lib/publicWeek";
import { useStore } from "@/store";
import { useUi } from "@/uiStore";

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
  const [drawer, setDrawer] = useState<string | null>(null);
  const cur = config.rules.currency;
  const t = calc.totals;
  const showPoints = t.points > 0;

  const groups = useMemo(() => {
    const query = q.trim().toLowerCase();
    return groupByDept(config.departments, employees, config.positions.map((p) => p.id))
      .map((g) => ({
        ...g,
        employees: g.employees.filter((e) => {
          const l = calc.lines[e.id];
          if (!l || l.gross <= 0) return false;
          return !query || (e.name + " " + e.passport).toLowerCase().includes(query);
        }),
      }))
      .filter((g) => g.employees.length);
  }, [config, employees, calc, q]);

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            Отчёт о премиях <span className="text-gradient text-[22px]">{period(start)}</span>
          </span>
        }
        subtitle="Кому и сколько начислено за неделю. Его проверяют админы; выдача — в разделе «Выдача»."
        actions={
          <>
            <PublishLink start={start} closed={false} build={() => buildPublicPayload(config, employees, entries, start, false)} />
            <Button onClick={() => toast.promise(downloadCurrentReport(), { loading: "Готовлю отчёт…", success: "Отчёт .xlsx скачан", error: "Не получилось" })}>
              <FileSpreadsheet size={16} className="text-good" /> Отчёт .xlsx
            </Button>
            {access.closeWeek && (
              <Button variant="primary" onClick={() => setUi({ closeWeek: true })}>
                Закрыть неделю
              </Button>
            )}
          </>
        }
      />

      <ReviewPanel start={start} total={t.gross} members={t.members} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Начислено" icon={<Wallet size={14} />} value={money(t.gross)} sub={cur} accent="var(--color-accent)" />
        <Stat label="Сотрудников" icon={<Users size={14} />} value={t.members} sub="с начислением" accent="var(--color-accent-2)" />
        <Stat label="Баллы" icon={<Sigma size={14} />} value={t.points.toLocaleString("ru-RU")} sub="за неделю" accent="#34d399" />
        <Stat label="Отделов" icon={<ReceiptText size={14} />} value={groups.length} sub="с начислениями" accent="#fbbf24" />
      </div>

      <div className="mb-3 relative w-full sm:w-64">
        <Input placeholder="Имя или паспорт" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!groups.length ? (
        <Card>
          <Empty
            icon={<ReceiptText size={24} />}
            title={t.members ? "Никто не подходит под поиск" : "Пока ничего не начислено"}
            text={t.members ? undefined : "Начисления появятся, как только на экране «Ввод недели» будут внесены действия или заданы ставки."}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const dt = calc.depts[g.dept.id];
            return (
              <Card key={g.dept.id} className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-3">
                  <Dot color={g.dept.color} />
                  <span className="font-semibold">{g.dept.name}</span>
                  {g.dept.mode === "fixed" && <Badge>ставки</Badge>}
                  <span className="num ml-auto text-xs text-muted">
                    {dt.members} чел. · {money(dt.gross, cur)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="text-left text-[11px] font-medium uppercase tracking-wider text-muted">
                        <th className="px-4 py-2 font-medium">Сотрудник</th>
                        <th className="px-2 py-2 font-medium">Паспорт</th>
                        {showPoints && <th className="px-2 py-2 text-right font-medium">Баллы</th>}
                        <th className="px-4 py-2 text-right font-medium">Начислено</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.employees.map((e) => {
                        const l = calc.lines[e.id];
                        const pos = config.positions.find((p) => p.id === e.positionId);
                        return (
                          <tr key={e.id} className="border-t border-white/[0.04] hover:bg-white/[0.02]">
                            <td className="px-4 py-2.5">
                              <button onClick={() => setDrawer(e.id)} className="flex cursor-pointer items-center gap-2.5 text-left">
                                <Avatar name={e.name} color={g.dept.color} size={30} />
                                <div>
                                  <div className="font-medium decoration-white/30 underline-offset-2 hover:underline">{e.name}</div>
                                  <div className="text-[11px] text-muted">
                                    {pos?.name}
                                    {l.capped && <span className="ml-1.5 text-warn">· лимит</span>}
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
                              <button
                                onClick={() => {
                                  navigator.clipboard?.writeText(e.passport);
                                  toast.success(`Паспорт ${e.passport} скопирован`);
                                }}
                                className="group/p inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[13px] text-fg-2 hover:bg-white/[0.05]"
                              >
                                {e.passport || <span className="text-bad">нет</span>}
                                <Copy size={12} className="opacity-0 transition group-hover/p:opacity-60" />
                              </button>
                            </td>
                            {showPoints && <td className="num px-2 text-right font-mono text-fg-2">{l.points || "—"}</td>}
                            <td className="num px-4 text-right font-mono text-[14px] font-semibold">{money(l.gross)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <EmployeeDrawer id={drawer} onClose={() => setDrawer(null)} />
    </div>
  );
}
