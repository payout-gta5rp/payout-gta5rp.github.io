import { Check, ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { fileToEmblem, saveBranding, THEMES, useBranding, type ThemeId } from "@/branding";
import { cn } from "@/lib/format";
import { useStore } from "@/store";
import { Button, Card, OrgMark } from "./ui";

/** Настройки → Оформление: цветовая тема и эмблема организации. */
export function BrandingSettings({ locked }: { locked: boolean }) {
  const b = useBranding();
  const short = useStore((s) => s.config.short);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const current = b.theme ?? "violet";

  const save = async (patch: Partial<typeof b>, ok: string) => {
    setBusy(true);
    try {
      await saveBranding({ ...b, ...patch });
      toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <Card className="p-5">
        <div className="font-semibold">Цветовая тема</div>
        <p className="mt-0.5 mb-4 text-xs text-muted">Видна всем участникам организации и на публичных ссылках.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(THEMES) as ThemeId[]).map((id) => {
            const t = THEMES[id];
            const on = id === current;
            return (
              <button
                key={id}
                disabled={locked || busy}
                onClick={() => !on && void save({ theme: id }, `Тема «${t.name}»`)}
                className={cn(
                  "group relative cursor-pointer overflow-hidden rounded-xl border p-3 text-left transition disabled:cursor-default",
                  on ? "border-transparent ring-2" : "border-white/[0.07] hover:border-white/[0.16]",
                )}
                style={{ background: t.ink[1], ...(on ? { ["--tw-ring-color" as string]: t.accent } : {}) }}
              >
                <div
                  className="pointer-events-none absolute -right-8 -top-10 size-28 rounded-full opacity-40 blur-2xl"
                  style={{ background: t.accent }}
                />
                <div className="relative mb-3 flex gap-1.5">
                  <span className="h-6 flex-1 rounded-md" style={{ background: `linear-gradient(135deg, ${t.accent}, ${t.accent2})` }} />
                  <span className="h-6 w-6 rounded-md" style={{ background: t.ink[3] }} />
                  <span className="h-6 w-6 rounded-md" style={{ background: t.ink[4] }} />
                </div>
                <div className="relative flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-fg">{t.name}</div>
                    <div className="text-[11px] text-muted">{t.hint}</div>
                  </div>
                  {on && (
                    <span className="grid size-6 place-items-center rounded-full" style={{ background: t.accent, color: t.onAccent }}>
                      <Check size={14} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="p-5">
        <div className="font-semibold">Эмблема</div>
        <p className="mt-0.5 mb-4 text-xs text-muted">В боковой панели, в отчёте губернатору и на публичных ссылках. Лучше квадратная картинка с прозрачным фоном.</p>
        <div className="flex items-center gap-4">
          <div className="grid size-28 place-items-center rounded-2xl border border-white/[0.07] bg-white/[0.02]">
            <OrgMark short={short} emblem={b.emblem} size={b.emblem ? 96 : 56} />
          </div>
          <div className="flex flex-col gap-2">
            <Button disabled={locked || busy} onClick={() => file.current?.click()}>
              <ImageUp size={15} /> {b.emblem ? "Заменить" : "Загрузить"}
            </Button>
            {b.emblem && (
              <Button variant="ghost" disabled={locked || busy} onClick={() => void save({ emblem: undefined }, "Эмблема убрана")}>
                <Trash2 size={15} /> Убрать
              </Button>
            )}
          </div>
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              await save({ emblem: await fileToEmblem(f) }, "Эмблема сохранена");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        />
      </Card>
    </div>
  );
}
