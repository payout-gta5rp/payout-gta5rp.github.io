import { ArrowRight, Building2, Crown, HardDriveUpload, Search, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { inviteLink, loadPlatformAdmins, loadReviewQueue, rpc, type PayoutReview, type PlatformRole, type Profile } from "@/cloud/api";
import { createCloudOrganization, useCloud } from "@/cloud/session";
import { Avatar, Badge, Button, Card, Input, Modal, PageHeader } from "@/components/ui";
import { migrateWorkspace } from "@/data/migrate";
import type { Workspace } from "@/data/templates";
import { money, period } from "@/lib/format";
import { go } from "@/lib/router";
import { useUi } from "@/uiStore";

/** Админ-панель платформы: организации, лидеры, админы сервера, перенос данных из браузера. */
export function AdminPage() {
  const a = useAccess();
  const platform = useCloud((s) => s.platformRole) ?? a.platform;
  const orgs = useCloud((s) => s.orgs);
  const setUi = useUi((s) => s.set);

  if (!platform) return <div className="p-10 text-center text-sm text-muted">Раздел только для админов платформы.</div>;

  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const leaderLink = async (orgId: string) => {
    try {
      const link = inviteLink(await rpc.createInvite(orgId, "leader"));
      await navigator.clipboard?.writeText(link);
      toast.success("Ссылка для лидера скопирована", { description: "Одноразовая, 7 дней. Прежний лидер станет заместителем." });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="text-accent" /> Админ-панель
          </span>
        }
        subtitle={platform === "superadmin" ? "Вы суперадмин платформы" : "Вы админ сервера: видите все организации и назначаете лидеров"}
        actions={
          platform === "superadmin" && (
            <Button variant="primary" onClick={() => setUi({ wizard: true })}>
              <Building2 size={16} /> Новая организация
            </Button>
          )
        }
      />

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card className="overflow-hidden">
          <div className="border-b border-white/[0.06] px-4 py-3 font-semibold">Организации · {orgs.length}</div>
          {!orgs.length && <div className="p-8 text-center text-sm text-muted">Организаций пока нет.</div>}
          <div className="divide-y divide-white/[0.05]">
            {orgs.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="grid size-9 place-items-center rounded-lg bg-white/[0.06] text-[10px] font-bold">{o.short.slice(0, 4)}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{o.name}</div>
                  <div className="text-xs text-muted">{o.role === "admin" ? "вы не участник — только просмотр" : `вы: ${o.role}`}</div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void leaderLink(o.id)}>
                  <Crown size={14} /> Ссылка для лидера
                </Button>
                <Button
                  size="sm"
                  onClick={async () => {
                    await useCloud.getState().selectOrg(o.id);
                    go({ name: "overview" });
                  }}
                >
                  Открыть <ArrowRight size={14} />
                </Button>
                {platform === "superadmin" && (
                  <button
                    title="Удалить организацию"
                    onClick={() => setToDelete({ id: o.id, name: o.name })}
                    className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-bad/10 hover:text-bad"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-5">
          <ReviewQueue />
          {platform === "superadmin" && <PlatformRoles />}
          {platform === "superadmin" && <MigrateFromBrowser />}
        </div>
      </div>
      <DeleteOrgModal org={toDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}

/** Отчёты о премиях, которые ждут решения админа. */
function ReviewQueue() {
  const orgs = useCloud((s) => s.orgs);
  const [list, setList] = useState<PayoutReview[] | null>(null);
  useEffect(() => {
    loadReviewQueue().then(setList, () => setList([]));
  }, []);
  const open = async (r: PayoutReview) => {
    await useCloud.getState().selectOrg(r.org_id);
    go({ name: "premiums" });
  };
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-white/[0.06] px-4 py-3 font-semibold">
        Отчёты на проверке{list?.length ? ` · ${list.length}` : ""}
      </div>
      {list && !list.length && <div className="p-6 text-center text-sm text-muted">Новых отчётов нет.</div>}
      <div className="divide-y divide-white/[0.05]">
        {list?.map((r) => {
          const o = orgs.find((x) => x.id === r.org_id);
          return (
            <div key={r.org_id + r.week_start} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{o?.name ?? "Организация"}</div>
                <div className="num text-xs text-muted">
                  {period(r.week_start)} · {money(r.total)} · {r.members} чел.
                </div>
              </div>
              <Button size="sm" onClick={() => void open(r)}>
                Проверить <ArrowRight size={14} />
              </Button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function PlatformRoles() {
  const me = useCloud((s) => s.user);
  const [list, setList] = useState<Awaited<ReturnType<typeof loadPlatformAdmins>>>([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Profile[]>([]);
  const reload = useCallback(async () => setList(await loadPlatformAdmins()), []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => rpc.findProfiles(q.trim()).then(setFound).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  const setRole = async (user: string, role: PlatformRole | null) => {
    try {
      await rpc.setPlatformRole(user, role);
      toast.success("Готово");
      setQ("");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Card className="p-5">
      <div className="mb-1 font-semibold">Админы платформы</div>
      <p className="mb-4 text-xs text-muted">
        Админы сервера видят все организации и назначают лидеров. Суперадминов лучше держать хотя бы двух — чтобы проект жил и без вас.
      </p>
      <div className="space-y-1.5">
        {list.map((r) => (
          <div key={r.user_id} className="flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-3 py-2">
            {r.profile?.avatar_url ? <img src={r.profile.avatar_url} className="size-7 rounded-full" alt="" /> : <Avatar name={r.profile?.username ?? "?"} size={28} />}
            <span className="min-w-0 flex-1 truncate text-sm">{r.profile?.username}</span>
            <Badge color={r.role === "superadmin" ? "#fbbf24" : "var(--color-accent)"}>{r.role === "superadmin" ? "суперадмин" : "админ"}</Badge>
            {r.user_id !== me?.id && (
              <button title="Снять" onClick={() => void setRole(r.user_id, null)} className="cursor-pointer rounded p-1 text-muted hover:text-bad">
                <ShieldOff size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="relative mt-4">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input placeholder="Найти пользователя по нику Discord" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>
      {found.length > 0 && (
        <div className="mt-2 space-y-1">
          {found.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/[0.03]">
              <span className="min-w-0 flex-1 truncate">{p.username}</span>
              <Button size="sm" variant="ghost" onClick={() => void setRole(p.id, "admin")}>
                Админ
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void setRole(p.id, "superadmin")}>
                Суперадмин
              </Button>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-faint">Найти можно только тех, кто хотя бы раз входил в Payout.</p>
    </Card>
  );
}

/** Перенос того, что раньше хранилось в этом браузере (локальный режим), в новую облачную организацию. */
function MigrateFromBrowser() {
  const [busy, setBusy] = useState(false);
  let local: Workspace | null = null;
  try {
    const raw = localStorage.getItem("payout:v1");
    const parsed = raw ? (JSON.parse(raw).state as Workspace) : null;
    local = parsed?.config && parsed.employees?.length ? migrateWorkspace(parsed) : null;
  } catch {
    local = null;
  }
  if (!local) return null;
  const ws = local;
  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2 font-semibold">
        <HardDriveUpload size={16} className="text-accent-2" /> Данные в этом браузере
      </div>
      <p className="mb-4 text-xs text-muted">
        Найдена организация «{ws.config.name || ws.config.short}»: {ws.employees.length} сотрудников, недель в архиве: {ws.archive.length}. Можно
        перенести её в облако одной кнопкой — данные в браузере останутся как есть.
      </p>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const cfg = { ...ws.config, name: ws.config.name || "Организация", short: ws.config.short || "ORG" };
            const id = await createCloudOrganization(cfg, ws.employees, ws.current.start, ws.current.entries, ws.archive);
            toast.success("Перенесено в облако", { description: "Теперь пригласите лидера" });
            await useCloud.getState().selectOrg(id);
            go({ name: "members" });
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <HardDriveUpload size={15} /> {busy ? "Переношу…" : "Перенести в облако"}
      </Button>
    </Card>
  );
}

/** Удаление организации: нужно ввести её название — защита от случайного клика. */
function DeleteOrgModal({ org, onClose }: { org: { id: string; name: string } | null; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => {
    setTyped("");
    onClose();
  };
  return (
    <Modal
      open={!!org}
      onClose={close}
      title="Удалить организацию?"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Отмена
          </Button>
          <Button
            variant="danger"
            disabled={typed !== org?.name || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await rpc.deleteOrganization(org!.id, typed);
                toast.success(`«${org!.name}» удалена`);
                close();
                await useCloud.getState().refresh();
                go({ name: "admin" });
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Trash2 size={15} /> Удалить навсегда
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-2">
        Удалятся все данные «{org?.name}»: сотрудники, текущая неделя, архив, участники, публичные ссылки и журнал. Вернуть можно только из
        резервной копии базы.
      </p>
      <p className="mt-4 mb-1.5 text-xs text-muted">Чтобы подтвердить, введите название организации:</p>
      <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={org?.name} autoFocus />
    </Modal>
  );
}
