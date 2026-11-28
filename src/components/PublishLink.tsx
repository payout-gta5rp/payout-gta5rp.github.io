import { Globe, Link2, Link2Off, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { loadPublicLink, publicLink, rpc } from "@/cloud/api";
import { useCloud } from "@/cloud/session";
import type { PublicPayload } from "@/lib/publicWeek";
import { Button } from "./ui";

/**
 * Публичная ссылка на итог недели: опубликовать, скопировать, обновить (для текущей недели), отозвать.
 * Только в облачном режиме и только для руководства.
 */
export function PublishLink({ start, closed, build }: { start: string; closed: boolean; build: () => PublicPayload }) {
  const a = useAccess();
  const orgId = useCloud((s) => s.orgId);
  const [link, setLink] = useState<{ token: string; updated_at: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const l = await loadPublicLink(orgId, start);
      setLink(l && !l.revoked_at ? l : null);
    } catch {
      setLink(null);
    }
  }, [orgId, start]);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (!a.cloud || !orgId || (a.role !== "leader" && a.role !== "deputy")) return null;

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
      const token = await rpc.publishWeek(orgId, start, build());
      await navigator.clipboard?.writeText(publicLink(token)).catch(() => {});
    }, link ? "Итог обновлён" : "Ссылка опубликована и скопирована");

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
          toast.success("Ссылка скопирована", { description: closed ? "Итог закрытой недели" : `Данные на ${new Date(link.updated_at).toLocaleString("ru-RU")}` });
        }}
      >
        <Link2 size={15} className="text-good" /> Скопировать ссылку
      </Button>
      {!closed && (
        <Button size="sm" variant="ghost" disabled={busy} title="Опубликовать актуальные цифры по той же ссылке" onClick={() => void publish()}>
          <RefreshCw size={14} /> Обновить
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={busy} title="Ссылка перестанет открываться" onClick={() => void run(() => rpc.revokeLink(orgId, start), "Ссылка отозвана")}>
        <Link2Off size={14} />
      </Button>
    </div>
  );
}
