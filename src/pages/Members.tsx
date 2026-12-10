import { Check, Copy, Crown, Link2, Settings, UserMinus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAccess } from "@/access";
import { inviteLink, loadInvites, loadMembers, rpc, type Member, type OrgRole } from "@/cloud/api";
import { currentOrg, useCloud } from "@/cloud/session";
import { Avatar, Badge, Button, Card, Empty, Modal, PageHeader, Select } from "@/components/ui";
import { cn, dmy } from "@/lib/format";
import { useStore } from "@/store";

const ROLE_NAME: Record<OrgRole, string> = { leader: "Лидер", deputy: "Заместитель", head: "Начальник отдела" };
const ROLE_COLOR: Record<OrgRole, string> = { leader: "#fbbf24", deputy: "var(--color-accent)", head: "var(--color-accent-2)" };
const RANK: Record<OrgRole, number> = { leader: 3, deputy: 2, head: 1 };

export function MembersPage() {
  const a = useAccess();
  const orgId = useCloud((s) => s.orgId);
  const me = useCloud((s) => s.user);
  const departments = useStore((s) => s.config.departments);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof loadInvites>>>([]);
  const [loading, setLoading] = useState(true);
  const [inviteRole, setInviteRole] = useState<OrgRole>("head");
  const [inviteDepts, setInviteDepts] = useState<string[]>([]);
  const [lastLink, setLastLink] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<unknown> } | null>(null);

  // Ранг текущего пользователя: админ платформы > лидер > заместитель
  const myRank = a.platform ? 4 : a.role === "leader" ? 3 : a.role === "deputy" ? 2 : 1;
  const assignable = (["leader", "deputy", "head"] as OrgRole[]).filter((r) => RANK[r] < myRank);
  // Доступ заместителей к настройкам выдаёт лидер (и суперадмин)
  const canGrant = a.role === "leader" || a.platform === "superadmin";

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const [m, i] = await Promise.all([loadMembers(orgId), loadInvites(orgId)]);
      setMembers(m.sort((x, y) => RANK[y.role] - RANK[x.role] || (x.profile?.username ?? "").localeCompare(y.profile?.username ?? "")));
      setInvites(i);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [orgId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (!assignable.includes(inviteRole) && assignable.length) setInviteRole(assignable[assignable.length - 1]);
  }, [assignable, inviteRole]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      await reload();
      await useCloud.getState().refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const createInvite = async () => {
    try {
      const token = await rpc.createInvite(orgId!, inviteRole, inviteRole === "head" ? inviteDepts : []);
      const link = inviteLink(token);
      setLastLink(link);
      await navigator.clipboard?.writeText(link);
      toast.success("Ссылка скопирована", { description: "Одноразовая, действует 7 дней" });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const org = currentOrg();
  const deptName = (id: string) => departments.find((d) => d.id === id)?.name ?? id;

  return (
    <div>
      <PageHeader title="Участники" subtitle={`${org?.name ?? ""} · кто и что может делать`} />

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-muted">Загружаю…</div>
          ) : !members.length ? (
            <Empty icon={<Users size={24} />} title="Пока никого" text="Создайте приглашение справа и отправьте ссылку." />
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {members.map((m) => {
                const canTouch = RANK[m.role] < myRank && m.user_id !== me?.id;
                const isMe = m.user_id === me?.id;
                return (
                  <div key={m.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    {m.profile?.avatar_url ? (
                      <img src={m.profile.avatar_url} alt="" className="size-9 rounded-full" />
                    ) : (
                      <Avatar name={m.profile?.username ?? "?"} size={36} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-medium">
                        {m.profile?.username ?? "Пользователь"}
                        {isMe && <span className="text-xs text-muted">(вы)</span>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <Badge color={ROLE_COLOR[m.role]}>{ROLE_NAME[m.role]}</Badge>
                        {m.role === "head" &&
                          (m.dept_ids.length ? m.dept_ids.map((d) => <Badge key={d}>{deptName(d)}</Badge>) : <span className="text-xs text-warn">отделы не выбраны</span>)}
                        {m.role === "deputy" &&
                          (canGrant ? (
                            <button
                              title={m.can_settings ? "Забрать доступ к настройкам" : "Разрешить менять настройки организации (кроме оформления)"}
                              onClick={() =>
                                act(
                                  () => rpc.setSettingsAccess(orgId!, m.user_id, !m.can_settings),
                                  m.can_settings ? "Доступ к настройкам забран" : "Доступ к настройкам выдан",
                                )
                              }
                              className={cn(
                                "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition",
                                m.can_settings
                                  ? "border-good/30 bg-good/10 text-good hover:bg-good/15"
                                  : "border-white/[0.08] text-muted hover:border-white/15 hover:text-fg",
                              )}
                            >
                              <Settings size={11} /> {m.can_settings ? "меняет настройки" : "дать доступ к настройкам"}
                            </button>
                          ) : (
                            m.can_settings && (
                              <Badge color="#34d399">
                                <Settings size={11} /> меняет настройки
                              </Badge>
                            )
                          ))}
                      </div>
                    </div>
                    {canTouch && (
                      <div className="flex items-center gap-1">
                        {m.role === "head" && (
                          <DeptPicker
                            value={m.dept_ids}
                            onChange={(d) => act(() => rpc.setMemberRole(orgId!, m.user_id, "head", d), "Отделы обновлены")}
                          />
                        )}
                        <Select
                          className="h-8 w-44 text-xs"
                          value={m.role}
                          onChange={(r) => act(() => rpc.setMemberRole(orgId!, m.user_id, r as OrgRole, r === "head" ? m.dept_ids : []), "Роль изменена")}
                          options={assignable.map((r) => ({ value: r, label: ROLE_NAME[r] }))}
                        />
                        <button
                          title="Снять с организации"
                          onClick={() =>
                            setConfirm({
                              text: `Снять ${m.profile?.username ?? "участника"} с организации?`,
                              run: () => rpc.removeMember(orgId!, m.user_id),
                            })
                          }
                          className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-bad/10 hover:text-bad"
                        >
                          <UserMinus size={15} />
                        </button>
                      </div>
                    )}
                    {/* Лидер передаёт роль; админ назначает лидера */}
                    {!isMe && m.role !== "leader" && (a.role === "leader" || a.platform) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setConfirm({
                            text:
                              a.role === "leader"
                                ? `Передать лидерство ${m.profile?.username}? Вы станете заместителем.`
                                : `Назначить ${m.profile?.username} лидером? Нынешний лидер станет заместителем.`,
                            run: () => rpc.setMemberRole(orgId!, m.user_id, "leader"),
                          })
                        }
                      >
                        <Crown size={14} /> Лидером
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card className="p-5">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <Link2 size={16} className="text-accent-2" /> Пригласить
            </div>
            <p className="mb-4 text-xs text-muted">Одноразовая ссылка на 7 дней. Человек открывает её, входит через Discord — и сразу в организации.</p>
            {assignable.length ? (
              <div className="space-y-3">
                <Select
                  value={inviteRole}
                  onChange={(v) => setInviteRole(v as OrgRole)}
                  options={assignable.map((r) => ({ value: r, label: ROLE_NAME[r] }))}
                />
                {inviteRole === "head" && (
                  <div>
                    <div className="mb-1.5 text-xs text-fg-2">Отделы начальника</div>
                    <div className="flex flex-wrap gap-1.5">
                      {departments.map((d) => {
                        const on = inviteDepts.includes(d.id);
                        return (
                          <button
                            key={d.id}
                            onClick={() => setInviteDepts(on ? inviteDepts.filter((x) => x !== d.id) : [...inviteDepts, d.id])}
                            className={cn(
                              "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition",
                              on ? "border-transparent text-fg" : "border-white/[0.08] text-muted hover:text-fg-2",
                            )}
                            style={on ? { background: d.color + "30", boxShadow: `inset 0 0 0 1px ${d.color}66` } : undefined}
                          >
                            {d.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <Button variant="primary" className="w-full" disabled={inviteRole === "head" && !inviteDepts.length} onClick={createInvite}>
                  <Link2 size={15} /> Создать ссылку
                </Button>
                {lastLink && (
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(lastLink);
                      toast.success("Скопировано");
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-left font-mono text-[11px] text-fg-2 hover:border-accent/40"
                  >
                    <span className="min-w-0 flex-1 truncate">{lastLink}</span>
                    <Copy size={13} />
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted">Приглашать могут лидер и заместители.</p>
            )}
          </Card>

          {invites.length > 0 && (
            <Card className="p-5">
              <div className="mb-3 text-sm font-semibold">Ждут ответа · {invites.length}</div>
              <div className="space-y-1.5">
                {invites.map((i) => (
                  <div key={i.token} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-xs">
                    <Badge color={ROLE_COLOR[i.role]}>{ROLE_NAME[i.role]}</Badge>
                    {i.role === "head" && <span className="truncate text-muted">{i.dept_ids.map(deptName).join(", ")}</span>}
                    <span className="ml-auto shrink-0 text-faint">до {dmy(i.expires_at)}</span>
                    <button
                      title="Скопировать ссылку"
                      onClick={() => {
                        void navigator.clipboard?.writeText(inviteLink(i.token));
                        toast.success("Скопировано");
                      }}
                      className="cursor-pointer rounded p-1 text-muted hover:text-fg"
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-5 text-xs leading-relaxed text-muted">
            <div className="mb-2 text-sm font-semibold text-fg">Кто что может</div>
            <p><b className="text-fg-2">Лидер</b> — всё: настройки, участники, ввод, ведомость, закрытие недели.</p>
            <p><b className="text-fg-2">Заместитель</b> — как лидер, но без настроек; приглашает и снимает начальников.</p>
            <p><b className="text-fg-2">Начальник отдела</b> — только вносит баллы своим отделам, сумм не видит.</p>
            <p><b className="text-fg-2">Админы сервера</b> — видят всё, назначают лидеров, данные недели не меняют.</p>
          </Card>
        </div>
      </div>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Подтвердите"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Отмена
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                const c = confirm!;
                setConfirm(null);
                await act(c.run, "Готово");
              }}
            >
              <Check size={15} /> Да
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-2">{confirm?.text}</p>
      </Modal>
    </div>
  );
}

function DeptPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const departments = useStore((s) => s.config.departments);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(value);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => (setSel(value), setOpen(true))}>
        Отделы
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Отделы начальника"
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button
              variant="primary"
              disabled={!sel.length}
              onClick={() => {
                setOpen(false);
                onChange(sel);
              }}
            >
              Сохранить
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {departments.map((d) => {
            const on = sel.includes(d.id);
            return (
              <button
                key={d.id}
                onClick={() => setSel(on ? sel.filter((x) => x !== d.id) : [...sel, d.id])}
                className={cn("cursor-pointer rounded-full border px-2.5 py-1 text-xs", on ? "border-transparent text-fg" : "border-white/[0.08] text-muted")}
                style={on ? { background: d.color + "30" } : undefined}
              >
                {d.name}
              </button>
            );
          })}
        </div>
      </Modal>
    </>
  );
}

