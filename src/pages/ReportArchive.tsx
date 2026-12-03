import { FileText, FolderArchive, Globe, Lock, PencilLine, ScrollText, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { useBranding } from "@/branding";
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Progress, Stat } from "@/components/ui";
import { downloadReportDocx } from "@/export/reportDocx";
import { cn, dmy, period } from "@/lib/format";
import { lineText, reportDepartments, reportProgress } from "@/lib/report";
import { deleteReport, useReportList, type SavedReport } from "@/lib/reportStore";
import { go } from "@/lib/router";
import { useStore } from "@/store";

/** Архив отчётов губернатору: все сохранённые недели, новые сверху. */
export function ReportArchivePage() {
  const a = useAccess();
  const current = useStore((s) => s.current.start);
  const { items, error, reload } = useReportList();
  const [query, setQuery] = useState("");
  const [toDelete, setToDelete] = useState<SavedReport | null>(null);

  const rows = useMemo(() => (items ?? []).map((it) => ({ ...it, progress: reportProgress(it.data) })), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [period(r.start), r.data.bonusTotal, r.data.signName, ...r.data.lines.map(lineText)].join(" ").toLowerCase().includes(q));
  }, [rows, query]);

  const published = rows.filter((r) => r.published).length;
  const submitted = rows.filter((r) => r.submittedAt).length;
  const open = (start: string) => go({ name: "report", id: start === current ? undefined : start });

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <FolderArchive className="text-accent" /> Архив отчётов
          </span>
        }
        subtitle="Все отчёты губернатору. Сданные защищены: менять и удалять их могут только админы сервера."
        actions={
          <>
            {rows.length > 0 && (
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по неделе или тексту" className="w-64 pl-9" />
              </div>
            )}
            <Button variant="primary" onClick={() => open(current)}>
              <ScrollText size={16} /> Отчёт этой недели
            </Button>
          </>
        }
      />

      {error ? (
        <Card className="p-10 text-center text-sm text-bad">{error}</Card>
      ) : !items ? (
        <Card className="p-10 text-center text-sm text-muted">Загружаю архив…</Card>
      ) : !rows.length ? (
        <Card>
          <Empty
            icon={<FolderArchive size={24} />}
            title="Отчётов пока нет"
            text="Отчёт попадает сюда после первой правки в разделе «Отчёт губернатору»."
            action={
              <Button variant="primary" onClick={() => open(current)}>
                <ScrollText size={16} /> Заполнить отчёт
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Отчётов" value={rows.length} accent="var(--color-accent)" />
            <Stat label="Сдано" value={submitted} sub={rows.length - submitted ? `черновиков: ${rows.length - submitted}` : undefined} accent="#34d399" />
            <Stat label="С публичной ссылкой" value={published} accent="var(--color-accent-2)" />
            <Stat label="Последний" value={<span className="text-[18px]">{period(rows[0].start)}</span>} accent="#fbbf24" />
          </div>
          {!shown.length ? (
            <Card className="p-10 text-center text-sm text-muted">Ничего не нашлось</Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((r) => (
                <ReportCard
                  key={r.start}
                  item={r}
                  current={r.start === current}
                  canDelete={r.submittedAt ? a.editArchive : a.editReport}
                  onOpen={() => open(r.start)} onDelete={() => setToDelete(r)} />
              ))}
            </div>
          )}
        </>
      )}

      <Modal
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Удалить отчёт?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Отмена
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const r = toDelete!;
                setToDelete(null);
                toast.promise(
                  deleteReport(r.start, r.published).then(reload),
                  { loading: "Удаляю…", success: `Отчёт за ${period(r.start)} удалён`, error: (e) => (e as Error).message },
                );
              }}
            >
              <Trash2 size={15} /> Удалить
            </Button>
          </>
        }
      >
        {toDelete && (
          <div className="space-y-2 text-sm text-fg-2">
            <p>
              Отчёт за <b className="text-fg">{period(toDelete.start)}</b> пропадёт насовсем: цифры, ссылки на доказательства и итог по премиям.
            </p>
            {toDelete.submittedAt && <p className="text-warn">Это сданный отчёт из архива.</p>}
            {toDelete.published && <p className="text-warn">Публичная ссылка на этот отчёт перестанет открываться.</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}

function ReportCard({
  item,
  current,
  canDelete,
  onOpen,
  onDelete,
}: {
  item: SavedReport & { progress: { filled: number; total: number } };
  current: boolean;
  canDelete: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const config = useStore((s) => s.config);
  const { emblem } = useBranding();
  const { data: r, start, progress, published, updatedAt, submittedAt } = item;
  const done = progress.filled === progress.total;
  const pct = progress.total ? (progress.filled / progress.total) * 100 : 0;
  const iconBtn = "grid size-8 cursor-pointer place-items-center rounded-lg text-muted transition hover:bg-white/[0.06] hover:text-fg";

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      className="glass group flex cursor-pointer flex-col rounded-2xl p-4 text-left outline-none transition hover:-translate-y-0.5 hover:border-white/15 focus-visible:ring-4 focus-visible:ring-accent/20"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[15px] font-semibold">{period(start)}</div>
          <div className="text-xs text-muted">{updatedAt ? `изменён ${dmy(updatedAt)}` : "сохранён в этом браузере"}</div>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {submittedAt ? (
            <Badge color="#34d399">
              <Lock size={11} /> сдан {dmy(submittedAt)}
            </Badge>
          ) : (
            <Badge color="#fbbf24">
              <PencilLine size={11} /> черновик
            </Badge>
          )}
          {current && <Badge color="var(--color-accent)">текущая</Badge>}
          {published && (
            <Badge color="var(--color-accent-2)">
              <Globe size={11} /> по ссылке
            </Badge>
          )}
        </div>
      </div>

      <div className="mt-4 text-xs text-muted">Итог по премиям</div>
      <div className={cn("num text-[22px] font-semibold tracking-tight", !r.bonusTotal.trim() && "text-faint")}>{r.bonusTotal.trim() || "не указан"}</div>

      <div className="mt-4">
        <div className="mb-1.5 flex justify-between text-xs">
          <span className={done ? "text-good" : "text-muted"}>{done ? "Всё заполнено" : `Заполнено ${progress.filled} из ${progress.total}`}</span>
          <span className="num text-faint">{r.lines.length} строк</span>
        </div>
        <Progress value={pct} />
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3">
        <span className="truncate text-xs text-muted">{r.signName.trim() || r.signTitle}</span>
        <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Скачать .docx"
            className={iconBtn}
            onClick={() =>
              toast.promise(downloadReportDocx({ report: r, start, short: config.short, departments: reportDepartments(r, config), emblem }), {
                loading: "Готовлю документ…",
                success: "Отчёт .docx скачан",
                error: (e) => (e as Error).message,
              })
            }
          >
            <FileText size={15} />
          </button>
          {canDelete && (
            <button type="button" title="Удалить отчёт" className={cn(iconBtn, "hover:bg-bad/10 hover:text-bad")} onClick={onDelete}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
