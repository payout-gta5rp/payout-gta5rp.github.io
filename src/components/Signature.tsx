import "@fontsource/dancing-script/400.css";
import "@fontsource/dancing-script/700.css";
import "@fontsource/pacifico/400.css";
import "@fontsource/caveat/400.css";
import "@fontsource/caveat/700.css";
import "@fontsource/great-vibes/400.css";
import { signatureStyle, type SignGlyph } from "@/lib/signature";

const INK = "#1d1f24";
const cssFont = (g: SignGlyph, font: string, px: number) => `${g.italic ? "italic " : ""}${g.bold ? "700 " : "400 "}${px}px "${font}", cursive`;
const PT = 4 / 3;

/** Рукописная подпись на странице: каждая буква со своим кеглем, жирностью и наклоном. */
export function Signature({ text, doc, className }: { text: string; doc: string; className?: string }) {
  const s = signatureStyle(text, doc);
  return (
    <span className={className} style={{ fontFamily: `"${s.font}", cursive`, color: INK, lineHeight: 1.2, whiteSpace: "pre" }} aria-label={text}>
      {s.glyphs.map((g, i) => (
        <span key={i} style={{ fontSize: `${g.size}pt`, fontWeight: g.bold ? 700 : 400, fontStyle: g.italic ? "italic" : "normal" }}>
          {g.ch}
        </span>
      ))}
    </span>
  );
}

/**
 * Та же подпись картинкой PNG — для .docx: в Word и WPS рукописных шрифтов нет,
 * а картинка выглядит одинаково везде. Размеры — в пикселях при 96 dpi.
 */
export async function signaturePng(text: string, doc: string, scale = 3): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  const s = signatureStyle(text, doc);
  if (!s.glyphs.length) return null;
  const fonts = s.glyphs.map((g) => cssFont(g, s.font, g.size * PT * scale));
  await Promise.all([...new Set(fonts)].map((f) => document.fonts.load(f, text).catch(() => [])));

  const ctx = document.createElement("canvas").getContext("2d")!;
  let width = 0;
  let ascent = 0;
  let descent = 0;
  const xs: number[] = [];
  s.glyphs.forEach((g, i) => {
    ctx.font = fonts[i];
    const m = ctx.measureText(g.ch);
    xs.push(width);
    width += m.width;
    ascent = Math.max(ascent, m.actualBoundingBoxAscent);
    descent = Math.max(descent, m.actualBoundingBoxDescent);
  });
  const pad = Math.round(8 * scale);
  const c = document.createElement("canvas");
  c.width = Math.ceil(width + pad * 2);
  c.height = Math.ceil(ascent + descent + pad * 2);
  const g2 = c.getContext("2d")!;
  g2.fillStyle = INK;
  g2.textBaseline = "alphabetic";
  s.glyphs.forEach((g, i) => {
    g2.font = fonts[i];
    g2.fillText(g.ch, pad + xs[i], pad + ascent);
  });
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), width: Math.round(c.width / scale), height: Math.round(c.height / scale) };
}
