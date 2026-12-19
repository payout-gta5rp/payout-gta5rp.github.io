/**
 * Рукописная подпись — перенос «весовой» системы из канцелярии EMS (Google Docs).
 *
 * Почерк человека постоянный: шрифт, жирность и наклон выбираются по имени и не меняются.
 * От документа к документу подпись чуть отличается: базовый кегль, разброс по буквам и «нажим»
 * зависят от документа. Случайность детерминированная — один и тот же документ всегда
 * показывает одну и ту же подпись, при каждом открытии и в .docx.
 */

/** Шрифты и их веса — как в EMS. */
export const SIGN_FONTS: Record<string, number> = {
  "Dancing Script": 35,
  Pacifico: 25,
  Caveat: 25,
  "Great Vibes": 15,
};

export interface SignGlyph {
  ch: string;
  /** Кегль в пунктах. */
  size: number;
  bold: boolean;
  italic: boolean;
}

export interface SignatureStyle {
  font: string;
  glyphs: SignGlyph[];
}

/** Строка → 32-битное число (FNV-1a). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Генератор случайных чисел [0, 1) с зерном (mulberry32). */
export function seeded(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted<T extends string>(map: Record<T, number>, rnd: () => number): T {
  const entries = Object.entries(map) as [T, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of entries) {
    if (r < w) return v;
    r -= w;
  }
  return entries[entries.length - 1][0];
}

const isLetter = (ch: string) => /[A-Za-zА-Яа-яЁё]/.test(ch);
const clamp = (n: number) => Math.max(14, Math.min(22, n));

/**
 * Стиль подписи.
 * @param text что пишется подписью, например «A.McLaren»
 * @param doc зерно документа (организация + неделя): от него зависят мелкие отличия
 */
export function signatureStyle(text: string, doc: string): SignatureStyle {
  const sign = text.trim();
  const person = seeded("sign:" + sign.toLowerCase());
  const font = weighted(SIGN_FONTS, person);
  const baseBold = weighted({ true: 30, false: 70 }, person) === "true";
  const baseItalic = weighted({ true: 60, false: 40 }, person) === "true";

  const rnd = seeded("sign:" + sign.toLowerCase() + "|" + doc);
  const baseSize = Number(weighted({ "16": 40, "17": 35, "18": 25 }, rnd));

  // Акцент чаще на фамилии (после первого пробела или точки: «A.McLaren», «Aori McLaren»)
  const cut = sign.search(/[ .]\S/);
  const lastName: number[] = [];
  if (cut >= 0) for (let i = cut + 1; i < sign.length; i++) if (isLetter(sign[i])) lastName.push(i);

  let accent = -1;
  if (sign.length >= 4 && rnd() < 0.7) {
    if (lastName.length) {
      const r = rnd();
      if (r < 0.55) accent = lastName[0];
      else if (r < 0.85) accent = lastName[Math.min(2, lastName.length - 1)];
      else accent = lastName[Math.floor(rnd() * lastName.length)];
    }
  } else if (rnd() < 0.35) {
    accent = [...sign].findIndex(isLetter);
  }
  const accent2 = lastName.length && rnd() < 0.25 ? lastName[Math.floor(rnd() * lastName.length)] : -1;

  const glyphs = [...sign].map((ch, i): SignGlyph => {
    let bold = baseBold;
    let italic = baseItalic;
    let size = baseSize;
    if (!isLetter(ch)) return { ch, size, bold, italic };
    const wordStart = i === 0 || /[ .]/.test(sign[i - 1]);
    if (wordStart) {
      if (rnd() < 0.35) size = clamp(size + 1);
    } else {
      if (rnd() < 0.12) italic = !italic;
      if (rnd() < 0.08) bold = !bold;
      if (rnd() < 0.14) {
        const r = rnd();
        size = clamp(size + (r < 0.15 ? -1 : r > 0.85 ? 1 : 0));
      }
    }
    if (i === accent || i === accent2) {
      bold = true;
      size = clamp(size + 1);
      if (rnd() < 0.55) italic = true;
    }
    return { ch, size, bold, italic };
  });
  return { font, glyphs };
}

/**
 * Поле подписи «Aori McLaren - A.McLaren»: до тире — имя обычным текстом, после — подпись.
 * Без тире подписью становится всё поле.
 */
export function splitSignName(value: string): { name: string; sign: string } {
  const v = value.trim();
  const m = v.match(/^(.*\S)\s+[-–—]\s+(\S.*)$/);
  return m ? { name: m[1], sign: m[2] } : { name: "", sign: v };
}
