import { Check, ClipboardCopy, FileSpreadsheet, FileText, Link2Off, Printer, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { rpc } from "@/cloud/api";
import { cloudEnabled } from "@/cloud/client";
import { AppMark, Badge, Button, Card, Dot, OrgMark, Stat } from "@/components/ui";
import { cn, dmy, money, period } from "@/lib/format";
import { applyTheme, type Branding } from "@/branding";
import { ReportDocument } from "@/components/ReportDocument";
import { downloadReportDocx } from "@/export/reportDocx";
import { reportPeriod, type PublicReport } from "@/lib/report";
import { payloadToTsv, payloadToXlsx, type PublicPayload } from "@/lib/publicWeek";

/** Страница по публичной ссылке: только опубликованная таблица, вход не нужен. */
export function PublicWeekPage({ token }: { token: string }) {
  const [state, setState] = useState<"loading" | "missing" | "ready">("loading");
  const [data, setData] = useState<{ payload: PublicPayload; updatedAt: string; branding: Branding; kind: "week" | "report" } | null>(null);

  useEffect(() => {
    if (!cloudEnabled) return setState("missing");
    rpc
      .getPublicWeek(token)
      .then((r) => {
        if (!r) return setState("missing");
        const branding = r.branding ?? {};
        applyTheme(branding.theme);
        setData({ payload: r.payload as PublicPayload, updatedAt: r.updatedAt, branding, kind: r.kind ?? "week" });
        setState("ready");
      })
      .catch(() => setState("missing"));
  }, [token]);

  if (state === "loading")
    return (
      <Shell>
        <div className="py-24 text-center text-sm text-muted">Загружаю…</div>
      </Shell>
    );
  if (state === "missing" || !data)
    return (
      <Shell>
        <Card className="mx-auto mt-16 max-w-md p-8 text-center">
          <Link2Off className="mx-auto mb-3 text-muted" />
          <div className="font-semibold">Ссылка не работает</div>
          <p className="mt-1 text-sm text-muted">Её отозвали или в ней опечатка. Попросите у руководства фракции новую.</p>
        </Card>
      </Shell>
    );

  if (data.kind === "report") return <PublicReportView p={data.payload as unknown as PublicReport} emblem={data.branding.emblem} updatedAt={data.updatedAt} />;

  const p = data.payload;
  const t = p.totals;
  const cur = p.currency;
  const groups = p.depts.map((d) => ({ dept: d, rows: p.rows.filter((r) => r.dept === d.id) })).filter((g) => g.rows.length);

  const download = async () => {
    const blob = await payloadToXlsx(p);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${p.short}_итог_${dmy(p.start)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(payloadToTsv(p));
    toast.success("Таблица скопирована", { description: "Вставьте в WPS, Excel или Google Таблицы через Ctrl+V" });
  };

  return (
    <Shell>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            {data.branding.emblem && <OrgMark short={p.short} emblem={data.branding.emblem} size={72} />}
          <div>
            <div className="flex items-center gap-2 text-sm text-muted">
              {p.orgName}
              <Badge color={p.closed ? "#34d399" : "#fbbf24"}>
                {p.closed ? "неделя закрыта" : `данные на ${new Date(data.updatedAt).toLocaleString("ru-RU")}`}
              </Badge>
            </div>
            <h1 className="mt-1 text-[28px] font-semibold tracking-tight">
              {p.short} · <span className="text-gradient">{period(p.start)}</span>
            </h1>
          </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void copy()}>
              <ClipboardCopy size={16} /> Скопировать таблицу
            </Button>
            <Button variant="primary" onClick={() => void download()}>
              <FileSpreadsheet size={16} /> Скачать .xlsx
            </Button>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Сотрудников" value={t.members} sub={p.showPoints ? `${t.points.toLocaleString("ru-RU")} баллов` : undefined} accent="var(--color-accent)" />
          <Stat label="Начислено" value={money(t.gross)} sub={cur} accent="var(--color-accent-2)" />
          <Stat label="К выдаче" value={money(t.net)} sub={`комиссия ${money(t.commission)}`} accent="#34d399" />
          <Stat label="Выдано" value={`${t.paidCount} из ${t.members}`} sub={t.unpaidNet ? `не выдано ${money(t.unpaidNet, cur)}` : "всё выдано"} accent="#fbbf24" />
        </div>

        <Card className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="px-4 py-3 font-medium">Сотрудник</th>
                <th className="px-2 py-3 font-medium">Паспорт</th>
                {p.showPoints && <th className="px-2 py-3 text-right font-medium">Баллы</th>}
                <th className="px-2 py-3 text-right font-medium">Начислено</th>
                <th className="px-2 py-3 text-right font-medium">К выдаче</th>
                <th className="px-4 py-3 font-medium">Статус</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g.dept.id} name={g.dept.name} color={g.dept.color} rows={g.rows} showPoints={p.showPoints} />
              ))}
            </tbody>
          </table>
        </Card>
        <p className="mt-4 text-center text-xs text-faint">Только просмотр · сформировано в Payout</p>
      </motion.div>
    </Shell>
  );
}

/** Отчёт губернатору по публичной ссылке: лист документа, печать в PDF и .docx. */
function PublicReportView({ p, emblem, updatedAt }: { p: PublicReport; emblem?: string; updatedAt: string }) {
  return (
    <Shell>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
          <div>
            <div className="text-sm text-muted">
              {p.orgName} · обновлено {new Date(updatedAt).toLocaleString("ru-RU")}
            </div>
            <h1 className="mt-1 text-[28px] font-semibold tracking-tight">
              Отчёт {p.short} · <span className="text-gradient">{reportPeriod(p.start)}</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.print()}>
              <Printer size={16} /> Печать / PDF
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                toast.promise(downloadReportDocx({ report: p.report, start: p.start, short: p.short, departments: p.departments, emblem }), {
                  loading: "Готовлю документ…",
                  success: "Отчёт .docx скачан",
                  error: (e) => (e as Error).message,
                })
              }
            >
              <FileText size={16} /> Скачать .docx
            </Button>
          </div>
        </div>
        <ReportDocument report={p.report} start={p.start} short={p.short} departments={p.departments} emblem={emblem} />
        <p className="mt-4 text-center text-xs text-faint print:hidden">Только просмотр · сформировано в Payout</p>
      </motion.div>
    </Shell>
  );
}

function GroupRows({ name, color, rows, showPoints }: { name: string; color: string; rows: PublicPayload["rows"]; showPoints: boolean }) {
  return (
    <>
      <tr>
        <td colSpan={6} className="border-t border-white/[0.06] bg-white/[0.02] px-4 py-2">
          <span className="flex items-center gap-2 text-[13px] font-semibold">
            <Dot color={color} /> {name}
          </span>
        </td>
      </tr>
      {rows.map((r, i) => (
        <tr key={i} className="border-t border-white/[0.04]">
          <td className="px-4 py-2">
            <div className="font-medium">{r.name}</div>
            <div className="text-[11px] text-muted">{r.position}</div>
          </td>
          <td className="px-2 font-mono text-fg-2">{r.passport || "—"}</td>
          {showPoints && <td className="num px-2 text-right font-mono text-fg-2">{r.points}</td>}
          <td className="num px-2 text-right font-mono">{money(r.gross)}</td>
          <td className="num px-2 text-right font-mono font-semibold">{money(r.net)}</td>
          <td className="px-4">
            <span className={cn("inline-flex items-center gap-1.5 text-[13px]", r.paid ? "text-good" : "text-bad")}>
              {r.paid ? <Check size={14} /> : <X size={14} />}
              {r.paid ? `Выдано${r.paidAt ? " " + dmy(r.paidAt) : ""}` : "Не выдано"}
            </span>
          </td>
        </tr>
      ))}
    </>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-full">
      <div className="aurora print:hidden" />
      <div className="relative mx-auto max-w-[1100px] px-4 py-8 md:px-8 print:p-0">
        <a href="#/" className="mb-8 flex items-center gap-2.5 print:hidden">
          <AppMark size={32} />
          <span className="text-[15px] font-semibold tracking-tight">Payout</span>
        </a>
        {children}
      </div>
    </div>
  );
}
