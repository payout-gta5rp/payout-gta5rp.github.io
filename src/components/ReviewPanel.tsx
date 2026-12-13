import { CheckCircle2, Clock, ExternalLink, Send, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { loadReview, rpc, type PayoutReview } from "@/cloud/api";
import { useCloud } from "@/cloud/session";
import { Button, Modal } from "@/components/ui";
import { cn, money } from "@/lib/format";

const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

/**
 * Проверка отчёта о премиях: руководство отправляет, админ сервера одобряет или возвращает.
 * Проверка ничего не блокирует — только фиксирует, что и когда проверили. Работает в облачной версии.
 */
export function ReviewPanel({ start, total, members }: { start: string; total: number; members: number }) {
  const a = useAccess();
  const orgId = useCloud((s) => s.orgId);
  const [r, setR] = useState<PayoutReview | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [ask, setAsk] = useState<null | "return" | "external">(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      setR(await loadReview(orgId, start));
    } catch {
      setR(null);
    }
    setLoaded(true);
  }, [orgId, start]);
  useEffect(() => {
    setLoaded(false);
    void reload();
  }, [reload]);

  if (!a.cloud || !orgId || !loaded) return null;
  const manager = a.role === "leader" || a.role === "deputy";
  const admin = !!a.platform;
  if (!manager && !admin) return null;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setAsk(null);
      setText("");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = () => run(() => rpc.submitPayoutReport(orgId, start, total, members), "Отчёт отправлен админам на проверку");
  const changed = r && r.status !== "returned" && Math.round(r.total) !== Math.round(total);

  const tone = !r
    ? { icon: <Send size={14} />, color: "text-muted", title: "Черновик · не отправлен админам", sub: "Когда начисления готовы — отправьте отчёт админам сервера." }
    : r.status === "submitted"
      ? { icon: <Clock size={14} />, color: "text-warn", title: "На проверке у админов", sub: `Отправлен ${dt(r.submitted_at)} · ${money(r.total)} · ${r.members} чел.` }
      : r.status === "approved"
        ? {
            icon: <CheckCircle2 size={14} />,
            color: "text-good",
            title: r.external ? "Одобрен вне приложения" : "Одобрен админом",
            sub: `${dt(r.decided_at)} · ${money(r.total)} · ${r.members} чел.${r.external ? " · отметило руководство" : ""}`,
          }
        : { icon: <Undo2 size={14} />, color: "text-bad", title: "Возвращён на доработку", sub: `${dt(r.decided_at)}` };

  return (
    <div className="relative border-t border-white/[0.06] bg-black/15 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("inline-flex items-center gap-2 rounded-full border border-current/25 bg-current/10 px-3 py-1 text-[13px] font-semibold", tone.color)}>
          {tone.icon}
          {tone.title}
        </span>
        <div className="min-w-0 flex-1 text-xs text-muted">{tone.sub}</div>
        {manager && (!r || r.status !== "submitted") && (
          <Button variant={!r || r.status === "returned" || changed ? "primary" : "ghost"} disabled={busy || !members} onClick={submit}>
            <Send size={15} /> {r ? "Отправить заново" : "Отправить на проверку"}
          </Button>
        )}
        {manager && r?.status !== "approved" && (
          <Button variant="ghost" disabled={busy || !members} onClick={() => setAsk("external")}>
            <ExternalLink size={15} /> Одобрено вне приложения
          </Button>
        )}
        {admin && r?.status === "submitted" && (
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setAsk("return")}>
              <Undo2 size={15} /> Вернуть
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => run(() => rpc.reviewPayoutReport(orgId, start, true), "Отчёт одобрен")}>
              <CheckCircle2 size={15} /> Одобрить
            </Button>
          </>
        )}
      </div>
      {r?.comment && (
        <div className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-[13px] text-fg-2">
          <span className="text-muted">{r.status === "returned" ? "Что исправить: " : "Комментарий: "}</span>
          {r.comment}
        </div>
      )}
      {changed && (
        <div className="mt-3 text-[13px] text-warn">
          ⚠ После отправки суммы изменились: сейчас {money(total)} ({members} чел.), а в отправленном — {money(r!.total)} ({r!.members} чел.).
          {manager && " Отправьте отчёт заново."}
        </div>
      )}

      <Modal
        open={!!ask}
        onClose={() => setAsk(null)}
        title={ask === "return" ? "Вернуть отчёт на доработку" : "Отчёт одобрен вне приложения"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)}>
              Отмена
            </Button>
            <Button
              variant="primary"
              disabled={busy || (ask === "return" && !text.trim())}
              onClick={() =>
                ask === "return"
                  ? run(() => rpc.reviewPayoutReport(orgId, start, false, text), "Отчёт возвращён")
                  : run(() => rpc.markPayoutApproved(orgId, start, total, members, text), "Отмечено: одобрено")
              }
            >
              {ask === "return" ? "Вернуть" : "Отметить одобренным"}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted">
          {ask === "return"
            ? "Руководство увидит комментарий прямо в отчёте."
            : "Например, если админы одобрили отчёт на форуме или в Discord. Будет видно, что отметило руководство, а не админ."}
        </p>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={ask === "return" ? "Что исправить" : "Где одобрили — например, ссылка на тему форума (необязательно)"}
          className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-faint focus:border-accent/50"
        />
      </Modal>
    </div>
  );
}
