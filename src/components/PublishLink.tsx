import { Globe, Link2, Link2Off, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { loadPublicLink, publicLink, rpc, type LinkKind } from "@/cloud/api";
import { useCloud } from "@/cloud/session";
import { Button } from "./ui";

/**
 * Публичная ссылка: итог недели или отчёт губернатору — для руководства (лидер и заместители).
 * Опубликовать, скопировать, обновить (если данные ещё меняются), отозвать. Только в облаке.
 */
export function PublishLink({
  start,
  closed,
  build,
  kind = "week",
}: {
  start: string;
  /** Данные больше не меняются — кнопка «Обновить» не нужна. */
  closed: boolean;
  build: () => unknown;
  kind?: LinkKind;
}) {
  const a = useAccess();
  const orgId = useCloud((s) => s.orgId);
  const [link, setLink] = useState<{ token: string; updated_at: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const l = await loadPublicLink(orgId, start, kind);
      setLink(l && !l.revoked_at ? l : null);
    } catch {
      setLink(null);
    }
  }, [orgId, start, kind]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const manager = a.role === "leader" || a.role === "deputy";
  const allowed = manager || (kind === "report" && a.platform === "superadmin");
  if (!a.cloud || !orgId || !allowed) return null;
  const what = kind === "report" ? "Отчёт" : "Итог";

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      await reload();
      toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const publish = () =>
    run(async () => {
      const token = await rpc.publishWeek(orgId, start, build(), kind);
      await navigator.clipboard?.writeText(publicLink(token)).catch(() => {});
    }, link ? `${what} обновлён по той же ссылке` : "Ссылка опубликована и скопирована");

  if (!link)
    return (
      <Button disabled={busy} onClick={() => void publish()}>
        <Globe size={16} className="text-accent-2" /> Публичная ссылка
      </Button>
    );

  return (
    <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] p-0.5">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          void navigator.clipboard?.writeText(publicLink(link.token));
          toast.success("Ссылка скопирована", { description: closed ? `${what} закрытой недели` : `Данные на ${new Date(link.updated_at).toLocaleString("ru-RU")}` });
        }}
      >
        <Link2 size={15} className="text-good" /> Скопировать ссылку
      </Button>
      {!closed && (
        <Button size="sm" variant="ghost" disabled={busy} title="Опубликовать актуальные цифры по той же ссылке" onClick={() => void publish()}>
          <RefreshCw size={14} /> Обновить
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={busy} title="Ссылка перестанет открываться" onClick={() => void run(() => rpc.revokeLink(orgId, start, kind), "Ссылка отозвана")}>
        <Link2Off size={14} />
      </Button>
    </div>
  );
}
