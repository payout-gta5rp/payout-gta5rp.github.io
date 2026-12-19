import { describe, expect, it } from "vitest";
import { SIGN_FONTS, signatureStyle, splitSignName } from "./signature";

const names = ["A.McLaren", "Thomas McLaren", "Aori McLaren", "V.Hale", "Dante Rivers", "N.Quinn", "Owen Blake", "S.Voss", "Iris Bell", "Kai Morgan"];

describe("подпись", () => {
  it("один и тот же документ — одна и та же подпись", () => {
    expect(signatureStyle("A.McLaren", "LSSD|2026-12-14")).toEqual(signatureStyle("A.McLaren", "LSSD|2026-12-14"));
  });

  it("почерк человека не меняется от документа к документу", () => {
    for (const n of names) {
      const a = signatureStyle(n, "LSSD|2026-12-07");
      const b = signatureStyle(n, "LSSD|2026-12-14");
      expect(b.font).toBe(a.font);
    }
  });

  it("в разных документах подпись чуть отличается", () => {
    const docs = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"].map((w) => JSON.stringify(signatureStyle("Thomas McLaren", "LSSD|" + w).glyphs));
    expect(new Set(docs).size).toBeGreaterThan(1);
  });

  it("у разных людей встречаются разные шрифты, все из списка", () => {
    const fonts = new Set(names.map((n) => signatureStyle(n, "x").font));
    expect(fonts.size).toBeGreaterThan(1);
    for (const f of fonts) expect(Object.keys(SIGN_FONTS)).toContain(f);
  });

  it("кегль в пределах 14–22, текст не теряется", () => {
    for (const n of names) {
      const s = signatureStyle(n, "LSSD|2026-12-14");
      expect(s.glyphs.map((g) => g.ch).join("")).toBe(n);
      for (const g of s.glyphs) expect(g.size >= 14 && g.size <= 22).toBe(true);
    }
  });

  it("поле подписи делится по тире", () => {
    expect(splitSignName("Aori McLaren - A.McLaren")).toEqual({ name: "Aori McLaren", sign: "A.McLaren" });
    expect(splitSignName("Aori McLaren — A.McLaren")).toEqual({ name: "Aori McLaren", sign: "A.McLaren" });
    expect(splitSignName("A.McLaren")).toEqual({ name: "", sign: "A.McLaren" });
    expect(splitSignName("  ")).toEqual({ name: "", sign: "" });
  });
});
