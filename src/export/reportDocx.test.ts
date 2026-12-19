import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { defaultReport, newLeader } from "@/lib/report";
import { buildReportDocx } from "./reportDocx";

describe("отчёт губернатору .docx", () => {
  it("содержит шапку, таблицу, строки с числами, ссылку на доказательства и подпись", async () => {
    const r = defaultReport({ short: "LSSD" });
    r.addressee = "Губернатору Fredrich Engelmann";
    r.leadership = [newLeader("Шериф", "Aori McLaren"), newLeader("Заместители Шерифа", "Tatsuki Depreseed\nLeya Depressed")];
    r.lines[2] = { ...r.lines[2], values: ["307"], proof: "https://imgur.com/a/x" };
    r.lines[3] = { ...r.lines[3], values: ["259"], proof: "javascript:alert(1)" };
    r.signTitle = "Sheriff LSSD";
    r.bonusTotal = "2.500.000$";
    const blob = await buildReportDocx({ report: r, start: "2026-11-16", short: "LSSD", departments: "ASD | SEB | SPD" });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const xml = await zip.file("word/document.xml")!.async("string");
    const plain = xml.replace(/<[^>]+>/g, "");
    for (const s of ["Губернатору Fredrich Engelmann", "16.11.2026 - 22.11.2026", "Aori McLaren", "Leya Depressed", "ASD | SEB | SPD", "Было выписано 307 штрафов", "Sheriff LSSD", "Итог по премиям: 2.500.000$"])
      expect(plain).toContain(s);
    const rels = await zip.file("word/_rels/document.xml.rels")!.async("string");
    expect(rels).toContain("https://imgur.com/a/x");
    expect(rels).not.toContain("javascript:");
  });

  it("подпись: имя текстом, роспись картинкой; без картинки — текстом", async () => {
    const r = defaultReport({ short: "LSSD" });
    r.signName = "Aori McLaren - A.McLaren";
    // 1×1 PNG
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const withImg = await JSZip.loadAsync(await (await buildReportDocx({ report: r, start: "2026-11-16", short: "LSSD", departments: "", signaturePng: { data: png, width: 120, height: 40 } })).arrayBuffer());
    const xml = (await withImg.file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(xml).toContain("Aori McLaren");
    expect(xml).not.toContain("A.McLaren");
    expect(Object.keys(withImg.files).some((f) => f.startsWith("word/media/"))).toBe(true);

    const plain = await JSZip.loadAsync(await (await buildReportDocx({ report: r, start: "2026-11-16", short: "LSSD", departments: "" })).arrayBuffer());
    expect((await plain.file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "")).toContain("A.McLaren");
  });
});
