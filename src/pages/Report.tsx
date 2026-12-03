import { ArrowDown, ArrowUp, FileText, Link2, Plus, ScrollText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { downloadReportDocx } from "@/export/reportDocx";
import { PublishLink } from "@/components/PublishLink";
import { useMemo, useState, type ReactNode } from "react";
import { useAccess } from "@/access";
import { useBranding } from "@/branding";
import { ReportDocument } from "@/components/ReportDocument";
import { Badge, Button, Card, Field, Input, PageHeader, Segmented, Select } from "@/components/ui";
import { cn, period } from "@/lib/format";
import { lineParts, missing, newLeader, newLine, PLACEHOLDER, reportDepartments, type PublicReport, type ReportData, type ReportLine } from "@/lib/report";
import { useWeekReport } from "@/lib/reportStore";
import { go } from "@/lib/router";
import { useStore } from "@/store";

/** Отчёт губернатору за неделю: слева заполнение, справа — готовый лист. */
export function ReportPage({ week }: { week?: string }) {
  const a = useAccess();
  const canEdit = !a.cloud || a.role === "leader" || a.role === "deputy" || a.platform === "superadmin";
  const config = useStore((s) => s.config);
  const current = useStore((s) => s.current.start);
  const archive = useStore((s) => s.archive);
  const { emblem } = useBranding();
  const start = week ?? current;
  const { data: r, update, saved, error } = useWeekReport(start, canEdit);
  const [mode, setMode] = useState<"fill" | "structure">("fill");

  const weeks = useMemo(
    () => [
      { value: current, label: `${period(current)} · текущая` },
      ...[...archive].reverse().map((w) => ({ value: w.start, label: `${period(w.start)} · закрыта` })),
    ],
    [current, archive],
  );

  const status = error ? (
    <Badge color="#fb7185">ошибка: {error}</Badge>
  ) : !canEdit ? (
    <Badge>только просмотр</Badge>
  ) : (
    <Badge color={saved ? "#34d399" : "#fbbf24"}>{saved ? "сохранено" : "сохраняю…"}</Badge>
  );

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <ScrollText className="text-accent" /> Отчёт губернатору
          </span>
        }
        subtitle={<span className="flex flex-wrap items-center gap-2">Еженедельный отчёт организации. Видит руководство: лидер и заместители. {status}</span>}
        actions={
          <>
            <Select value={start} onChange={(v) => go({ name: "report", id: v === current ? undefined : v })} options={weeks} className="w-64" />
            {r && (
              <PublishLink
                kind="report"
                start={start}
                closed={false}
                build={(): PublicReport => ({ report: r, start, short: config.short, orgName: config.name, departments: reportDepartments(r, config) })}
              />
            )}
            {r && (
              <Button
                variant="primary"
                onClick={() =>
                  toast.promise(downloadReportDocx({ report: r, start, short: config.short, departments: reportDepartments(r, config), emblem }), {
                    loading: "Готовлю документ…",
                    success: "Отчёт .docx скачан — открывается в WPS и Word",
                    error: (e) => (e as Error).message,
                  })
                }
              >
                <FileText size={16} /> Скачать .docx
              </Button>
            )}
          </>
        }
      />

      {!r ? (
        <Card className="p-10 text-center text-sm text-muted">{error ?? "Загружаю отчёт…"}</Card>
      ) : (
        <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,760px)]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented
                value={mode}
                onChange={setMode}
                options={[
                  { value: "fill", label: "Цифры недели" },
                  { value: "structure", label: "Шапка и строки" },
                ]}
              />
              {mode === "fill" && missing(r).length > 0 && <span className="text-xs text-warn">Не заполнено: {missing(r).join(", ")}</span>}
            </div>
            <fieldset disabled={!canEdit} className="contents">
              {mode === "fill" ? <Fill r={r} update={update} /> : <Structure r={r} update={update} deptAuto={config.departments.map((d) => d.name).join(" | ")} />}
            </fieldset>
          </div>
          <div className="2xl:sticky 2xl:top-0">
            <ReportDocument report={r} start={start} short={config.short} departments={reportDepartments(r, config)} emblem={emblem} />
          </div>
        </div>
      )}
    </div>
  );
}

type Update = (fn: (r: ReportData) => ReportData) => void;

const setLine = (update: Update, id: string, patch: Partial<ReportLine>) =>
  update((r) => ({ ...r, lines: r.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

/** Еженедельное заполнение: числа прямо в предложениях, ссылки на доказательства, итог по премиям. */
function Fill({ r, update }: { r: ReportData; update: Update }) {
  return (
    <>
      <Card className="divide-y divide-white/[0.05]">
        {r.lines.map((l, i) => (
          <div key={l.id} className="flex flex-col gap-2.5 p-4">
            <div className="flex items-baseline gap-3 text-[14px] leading-8">
              <span className="num w-5 shrink-0 text-right text-xs text-faint">{i + 1}</span>
              <span className="flex flex-wrap items-baseline gap-x-1.5">
                {lineParts(l).map((part, k) => (
                  <span key={k} className="contents">
                    {k > 0 && (
                      <input
                        value={l.values[k - 1] ?? ""}
                        inputMode="numeric"
                        placeholder="0"
                        onChange={(e) => {
                          const values = [...l.values];
                          values[k - 1] = e.target.value;
                          setLine(update, l.id, { values });
                        }}
                        className="num h-8 w-20 rounded-lg border border-accent/30 bg-accent/[0.08] px-2 text-center font-mono text-[14px] font-semibold text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/15"
                      />
                    )}
                    {part && <span className="text-fg-2">{part}</span>}
                  </span>
                ))}
              </span>
            </div>
            <div className="relative ml-8">
              <Link2 size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <Input
                value={l.proof}
                onChange={(e) => setLine(update, l.id, { proof: e.target.value })}
                placeholder="Ссылка на доказательства (imgur, YouTube, Discord…)"
                className={cn("h-8 pl-9 text-[13px]", l.proof.trim() && "text-accent-2")}
              />
            </div>
          </div>
        ))}
      </Card>
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Итог по премиям" hint="Вписывается вручную, как в документе">
          <Input value={r.bonusTotal} onChange={(e) => update((x) => ({ ...x, bonusTotal: e.target.value }))} placeholder="2.500.000$" className="font-mono" />
        </Field>
        <Field label="Подпись">
          <Input value={r.signName} onChange={(e) => update((x) => ({ ...x, signName: e.target.value }))} placeholder="Aori McLaren - A.McLaren" />
        </Field>
      </Card>
    </>
  );
}

function Section({ title, text, children, action }: { title: string; text?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold">{title}</div>
          {text && <div className="mt-0.5 text-xs text-muted">{text}</div>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

const move = <T,>(list: T[], i: number, d: number) => {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

function Tools({ onUp, onDown, onDelete }: { onUp: () => void; onDown: () => void; onDelete: () => void }) {
  const b = "grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-white/[0.06] hover:text-fg";
  return (
    <div className="flex shrink-0 items-center">
      <button type="button" title="Выше" onClick={onUp} className={b}>
        <ArrowUp size={14} />
      </button>
      <button type="button" title="Ниже" onClick={onDown} className={b}>
        <ArrowDown size={14} />
      </button>
      <button type="button" title="Удалить" onClick={onDelete} className={cn(b, "hover:bg-bad/10 hover:text-bad")}>
        <Trash2 size={14} />
      </button>
    </div>
  );
}

/** Структура отчёта: меняется редко и переносится на следующие недели. */
function Structure({ r, update, deptAuto }: { r: ReportData; update: Update; deptAuto: string }) {
  const set = (patch: Partial<ReportData>) => update((x) => ({ ...x, ...patch }));
  return (
    <>
      <Section title="Шапка" text="Переносится на следующие недели — менять каждую неделю не нужно.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Заголовок">
            <Input value={r.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Кому">
            <Input value={r.addressee} onChange={(e) => set({ addressee: e.target.value })} placeholder="Губернатору Fredrich Engelmann" />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Отделы" hint={r.departments == null ? "Берутся из настроек организации" : undefined}>
              <div className="flex gap-2">
                <Input
                  value={r.departments ?? deptAuto}
                  onChange={(e) => set({ departments: e.target.value })}
                  className={cn("flex-1", r.departments == null && "text-muted")}
                />
                {r.departments != null && (
                  <Button type="button" variant="ghost" onClick={() => set({ departments: null })}>
                    Из настроек
                  </Button>
                )}
              </div>
            </Field>
          </div>
        </div>
      </Section>

      <Section
        title="Начальство организации"
        text="Каждое имя — с новой строки."
        action={
          <Button type="button" size="sm" onClick={() => set({ leadership: [...r.leadership, newLeader()] })}>
            <Plus size={14} /> Группа
          </Button>
        }
      >
        <div className="space-y-3">
          {r.leadership.map((l, i) => (
            <div key={l.id} className="flex gap-2">
              <div className="grid flex-1 gap-2">
                <Input
                  value={l.title}
                  placeholder="Шериф"
                  onChange={(e) => set({ leadership: r.leadership.map((x) => (x.id === l.id ? { ...x, title: e.target.value } : x)) })}
                />
                <textarea
                  value={l.names}
                  rows={Math.max(1, l.names.split("\n").length)}
                  placeholder="Aori McLaren"
                  onChange={(e) => set({ leadership: r.leadership.map((x) => (x.id === l.id ? { ...x, names: e.target.value } : x)) })}
                  className="min-h-9 resize-none rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-fg outline-none placeholder:text-faint focus:border-accent/60 focus:ring-4 focus:ring-accent/15"
                />
              </div>
              <Tools
                onUp={() => set({ leadership: move(r.leadership, i, -1) })}
                onDown={() => set({ leadership: move(r.leadership, i, 1) })}
                onDelete={() => set({ leadership: r.leadership.filter((x) => x.id !== l.id) })}
              />
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Что сделано за неделю"
        text={`Вместо числа пишите ${PLACEHOLDER} — на вкладке «Цифры недели» там будет поле. Строк без ${PLACEHOLDER} это не касается.`}
        action={
          <Button type="button" size="sm" onClick={() => set({ lines: [...r.lines, newLine("Было … {n} …")] })}>
            <Plus size={14} /> Строка
          </Button>
        }
      >
        <Field label="Заголовок раздела">
          <Input value={r.heading} onChange={(e) => set({ heading: e.target.value })} />
        </Field>
        <div className="mt-4 space-y-2">
          {r.lines.map((l, i) => (
            <div key={l.id} className="flex items-center gap-2">
              <span className="num w-5 shrink-0 text-right text-xs text-faint">{i + 1}</span>
              <Input value={l.text} onChange={(e) => setLine(update, l.id, { text: e.target.value })} className="flex-1" />
              <Tools
                onUp={() => set({ lines: move(r.lines, i, -1) })}
                onDown={() => set({ lines: move(r.lines, i, 1) })}
                onDelete={() => set({ lines: r.lines.filter((x) => x.id !== l.id) })}
              />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Подпись">
        <Field label="Должность и организация">
          <Input value={r.signTitle} onChange={(e) => set({ signTitle: e.target.value })} placeholder="Sheriff LSSD" />
        </Field>
      </Section>
    </>
  );
}
