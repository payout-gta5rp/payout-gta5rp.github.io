/**
 * Оформление организации: цветовая тема и эмблема.
 * В облаке хранится у организации (меняет лидер), в локальном режиме — в этом браузере.
 * Тема перекрашивает CSS-переменные Tailwind (--color-accent, --color-ink-*), поэтому
 * все классы вида bg-accent/20 и bg-ink-900 подхватывают её без правок разметки.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { rpc } from "@/cloud/api";
import { currentOrg, useCloud } from "@/cloud/session";

export type ThemeId = "violet" | "sheriff" | "police" | "emerald" | "crimson";

export interface Branding {
  theme?: ThemeId;
  /** Ужатая картинка (data URL). */
  emblem?: string;
}

interface Theme {
  name: string;
  hint: string;
  accent: string;
  accent2: string;
  onAccent: string;
  /** ink-950 … ink-600 */
  ink: [string, string, string, string, string, string];
}

export const THEMES: Record<ThemeId, Theme> = {
  violet: { name: "Неон", hint: "фиолетовый и бирюза", accent: "#8b6cff", accent2: "#22d3ee", onAccent: "#ffffff", ink: ["#06070b", "#0b0d14", "#10131c", "#151925", "#1e2333", "#2a3043"] },
  sheriff: { name: "Шериф", hint: "золото на тёмно-синем", accent: "#d9ad5b", accent2: "#8fb3e8", onAccent: "#1a1206", ink: ["#040812", "#09101e", "#0d1628", "#121d33", "#1a2943", "#253857"] },
  police: { name: "Полиция", hint: "синий и голубой", accent: "#4f8cff", accent2: "#38bdf8", onAccent: "#ffffff", ink: ["#05080f", "#0a0f1a", "#0e1422", "#131a2c", "#1b2439", "#26304a"] },
  emerald: { name: "Изумруд", hint: "медики, госслужбы", accent: "#2dd4bf", accent2: "#a3e635", onAccent: "#04201c", ink: ["#040a09", "#08110f", "#0c1715", "#111e1b", "#192a26", "#233833"] },
  crimson: { name: "Багрянец", hint: "красный и оранжевый", accent: "#f43f5e", accent2: "#fb923c", onAccent: "#ffffff", ink: ["#0b0607", "#120b0d", "#181012", "#1f1518", "#2a1d21", "#3a282d"] },
};

const INK = ["950", "900", "850", "800", "700", "600"] as const;

export function applyTheme(id: ThemeId | undefined) {
  const t = THEMES[id ?? "violet"] ?? THEMES.violet;
  const s = document.documentElement.style;
  s.setProperty("--color-accent", t.accent);
  s.setProperty("--color-accent-2", t.accent2);
  s.setProperty("--color-on-accent", t.onAccent);
  INK.forEach((k, i) => s.setProperty(`--color-ink-${k}`, t.ink[i]));
  document.documentElement.dataset.theme = id ?? "violet";
}

/** Оформление в локальном режиме (без облака). */
const useLocalBranding = create<{ branding: Branding; set: (b: Branding) => void }>()(
  persist((set) => ({ branding: {}, set: (branding) => set({ branding }) }), { name: "payout:branding" }),
);

/** Один и тот же пустой объект: селектор zustand не должен каждый раз возвращать новый — это бесконечная перерисовка. */
const NONE: Branding = {};

/** Оформление из облачного состояния; null — облака нет. Пока организация не выбрана — NONE. */
export const selectBranding = (s: { status: string; orgs: { id: string; branding?: Branding }[]; orgId: string | null }): Branding | null =>
  s.status === "off" ? null : (s.orgs.find((o) => o.id === s.orgId)?.branding ?? NONE);

/** Оформление текущей организации. */
export function useBranding(): Branding {
  const cloud = useCloud(selectBranding);
  const local = useLocalBranding((s) => s.branding);
  return cloud ?? local;
}

export async function saveBranding(b: Branding) {
  if (useCloud.getState().status === "off") return useLocalBranding.getState().set(b);
  const org = currentOrg();
  if (!org) return;
  await rpc.updateBranding(org.id, b);
  useCloud.setState({ orgs: useCloud.getState().orgs.map((o) => (o.id === org.id ? { ...o, branding: b } : o)) });
}

/** Держит цвета интерфейса в соответствии с темой (override — для публичных страниц). */
export function useThemeSync(override?: ThemeId | null) {
  const b = useBranding();
  const id = override === undefined ? b.theme : (override ?? undefined);
  useEffect(() => applyTheme(id), [id]);
}

/** Ужать загруженную картинку до квадрата 256×256 (с полями, без обрезки) — для хранения в базе. */
export async function fileToEmblem(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Нужна картинка (PNG, JPG, WebP)");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error("Не удалось открыть картинку"));
      i.src = url;
    });
    const k = Math.min(size / img.width, size / img.height);
    const w = Math.round(img.width * k);
    const h = Math.round(img.height * k);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    const webp = canvas.toDataURL("image/webp", 0.9);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
