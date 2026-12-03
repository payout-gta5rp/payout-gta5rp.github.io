import { ArrowDown, ArrowUp, FileText, Link2, Lock, Plus, ScrollText, Send, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { downloadReportDocx } from "@/export/reportDocx";
import { PublishLink } from "@/components/PublishLink";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAccess } from "@/access";
import { useBranding } from "@/branding";
import { ReportDocument } from "@/components/ReportDocument";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Segmented, Select } from "@/components/ui";
import { cn, dmy, period } from "@/lib/format";
import { isIsoDate, lineParts, missing, newLeader, newLine, PLACEHOLDER, reportDepartments, weekStartFor, type PublicReport, type ReportData, type ReportLine } from "@/lib/report";
import { useReportWeeks, useWeekReport } from "@/lib/reportStore";
import { go } from "@/lib/router";
import { useStore } from "@/store";

/** Отчёт губернатору за неделю: слева заполнение, справа — готовый лист. */
export function ReportPage({ week }: { week?: string }) {
  const a = useAccess();
  const config = useStore((s) => s.config);
  const current = useStore((s) => s.current.start);
  const archive = useStore((s) => s.archive);
  const { emblem } = useBranding();
  const start = isIsoDate(week) ? week : current;
  const { data: r, update, saved, error, submittedAt, submit, unsubmit, canEdit } = useWeekReport(start, { draft: a.editReport, archive: a.editArchive });
  const withReports = useReportWeeks(saved ? `${start}:${submittedAt}` : null);
  const [mode, setMode] = useState<"fill" | "structure">("fill");
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const weeks = useMemo(() => {
    const closed = new Set(archive.map((w) => w.start));
    const reported = new Set(withReports);
    const all = new Set([current, start, ...closed, ...reported]);
    return [...all]
      .sort()
      .reverse()
      .map((w) => ({
        value: w,
        label: `${period(w)} · ${w === current ? "текущая" : closed.has(w) ? "закрыта" : reported.has(w) ? "есть отчёт" : "новый отчёт"}`,
      }));
  }, [current, start, archive, withReports]);
  const openWeek = (w: string) => go({ name: "report", id: w === current ? undefined : w });

  const status = error ? (
    <Badge color="#fb7185">ошибка: {error}</Badge>
  ) : submittedAt ? (
    <Badge color="#34d399">
      <Lock size={11} /> сдан {dmy(submittedAt)}
    </Badge>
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
            <Select value={start} onChange={openWeek} options={weeks} className="w-64" />
            <label title="Открыть отчёт за неделю, в которую попадает этот день" className="flex items-center gap-2 text-xs text-muted">
              или день
              <Input
                type="date"
                value={start}
                onChange={(e) => isIsoDate(e.target.value) && openWeek(weekStartFor(e.target.value, current))}
                className="w-40 font-mono"
              />
            </label>
            {r && (
              <PublishLink
                kind="report"
                start={start}
                closed={false}
                build={(): PublicReport => ({ report: r, start, short: config.short, orgName: config.name, departments: reportDepartments(r, config) })}
              />
            )}
            {r && !submittedAt && a.editReport && (
              <Button onClick={() => setConfirmSubmit(true)}>
                <Send size={15} /> Сдать отчёт
              </Button>
            )}
            {r && submittedAt && a.editArchive && (
              <Button
                variant="ghost"
                onClick={() => toast.promise(unsubmit(), { loading: "Возвращаю…", success: "Отчёт снова черновик", error: (e) => (e as Error).message })}
              >
                <Undo2 size={15} /> Вернуть в черновик
              </Button>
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
            {submittedAt && (
              <Card className="flex items-start gap-3 border-good/25 bg-good/[0.06] p-4 text-sm">
                <Lock size={16} className="mt-0.5 shrink-0 text-good" />
                <div>
                  <div className="font-medium">Отчёт сдан {new Date(submittedAt).toLocaleString("ru-RU")} и лежит в архиве</div>
                  <div className="mt-0.5 text-muted">
                    {a.editArchive
                      ? "Ты админ: можешь поправить его, вернуть в черновик или удалить."
                      : "Лидер и заместители его только читают. Поправить или удалить сданный отчёт может админ сервера."}
                  </div>
                </div>
              </Card>
            )}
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

      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title="Сдать отчёт?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmSubmit(false)}>
              Отмена
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmSubmit(false);
                toast.promise(submit(), { loading: "Сдаю…", success: "Отчёт сдан и ушёл в архив", error: (e) => (e as Error).message });
              }}
            >
              <Send size={15} /> Сдать
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm text-fg-2">
          <p>
            Отчёт за <b className="text-fg">{period(start)}</b> уйдёт в архив. После этого лидер и заместители не смогут его менять или удалить — только админ сервера.
          </p>
          {r && missing(r).length > 0 && <p className="text-warn">Ещё не заполнено: {missing(r).join(", ")}.</p>}
        </div>
      </Modal>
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

/** Люди в группе начальства: у каждого своё поле. Enter — следующее имя, Backspace в пустом — убрать. Хранится строками через перевод строки. */
const NL = String.fromCharCode(10);

function NameList({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const names = value === "" ? [""] : value.split(NL);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  useEffect(() => {
    if (focus == null) return;
    refs.current[focus]?.focus();
    setFocus(null);
  }, [focus]);
  const save = (list: string[]) => onChange(list.join(NL));
  const insert = (at: number) => {
    save([...names.slice(0, at), "", ...names.slice(at)]);
    setFocus(at);
  };
  return (
    <div className="space-y-1.5 pl-3">
      {names.map((n, k) => (
        <div key={k} className="flex items-center gap-1.5">
          <Input
            ref={(el) => {
              refs.current[k] = el;
            }}
            value={n}
            placeholder="Имя Фамилия"
            className="h-8 flex-1 text-[13px]"
            onChange={(e) => save(names.map((x, j) => (j === k ? e.target.value : x)))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                insert(k + 1);
              } else if (e.key === "Backspace" && n === "" && names.length > 1) {
                e.preventDefault();
                save(names.filter((_, j) => j !== k));
                setFocus(Math.max(0, k - 1));
              }
            }}
          />
          <button
            type="button"
            title="Убрать"
            disabled={names.length === 1 && n === ""}
            onClick={() => save(names.length === 1 ? [""] : names.filter((_, j) => j !== k))}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-bad/10 hover:text-bad disabled:opacity-0"
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => insert(names.length)} className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs text-muted hover:bg-white/[0.05] hover:text-fg">
        <Plus size={13} /> Ещё человек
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
        text="Группа — это должность (Шериф, Заместители Шерифа) и люди на ней."
        action={
          <Button type="button" size="sm" onClick={() => set({ leadership: [...r.leadership, newLeader()] })}>
            <Plus size={14} /> Группа
          </Button>
        }
      >
        <div className="space-y-3">
          {r.leadership.map((l, i) => (
            <div key={l.id} className="flex gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Input
                  value={l.title}
                  placeholder="Должность, например: Заместители Шерифа"
                  className="font-semibold"
                  onChange={(e) => set({ leadership: r.leadership.map((x) => (x.id === l.id ? { ...x, title: e.target.value } : x)) })}
                />
                <NameList value={l.names} onChange={(names) => set({ leadership: r.leadership.map((x) => (x.id === l.id ? { ...x, names } : x)) })} />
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
