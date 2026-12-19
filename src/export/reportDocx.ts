/**
 * Отчёт губернатору в .docx — тот же документ, что раньше делали руками в WPS:
 * шапка, таблица (период, начальство, отделы), «что сделано» со ссылками «Док-ва», подпись.
 * Библиотека docx подгружается только при скачивании.
 */
import { lineText, reportPeriod, safeUrl, type ReportData } from "@/lib/report";
import { splitSignName } from "@/lib/signature";

export interface ReportDocxInput {
  report: ReportData;
  start: string;
  short: string;
  departments: string;
  /** Эмблема в PNG (Word не понимает WebP). */
  emblemPng?: Uint8Array;
  /** Рукописная подпись картинкой; без неё подпись пишется обычным текстом. */
  signaturePng?: { data: Uint8Array; width: number; height: number } | null;
}

const FONT = "Times New Roman";

export async function buildReportDocx({ report: r, start, short, departments, emblemPng, signaturePng }: ReportDocxInput): Promise<Blob> {
  const d = await import("docx");
  const { AlignmentType, BorderStyle, Document, ExternalHyperlink, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } = d;
  const period = reportPeriod(start);
  const sign = splitSignName(r.signName);
  const pt = (n: number) => n * 2; // docx меряет кегль в половинах пункта
  const text = (t: string, o: { size?: number; bold?: boolean; color?: string } = {}) =>
    new TextRun({ text: t, font: FONT, size: pt(o.size ?? 12), bold: o.bold, color: o.color });
  const para = (children: InstanceType<typeof TextRun | typeof ExternalHyperlink>[], o: { center?: boolean; before?: number; after?: number } = {}) =>
    new Paragraph({ children, alignment: o.center ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: o.before ?? 0, after: o.after ?? 0 } });

  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
  const line = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
  const borders = { top: line, bottom: line, left: line, right: line };

  // Шапка: текст слева, эмблема справа (таблица без рамок)
  const headText = [
    para([text(r.title, { size: 14 })], { after: 160 }),
    para([text(short, { size: 26 })]),
    para([text(period, { size: 9 })], { after: 200 }),
    ...(r.addressee.trim() ? [para([text(r.addressee, { size: 16, bold: true })], { after: 240 })] : []),
  ];
  const header = emblemPng
    ? new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: noBorders,
        rows: [
          new TableRow({
            children: [
              new TableCell({ width: { size: 75, type: WidthType.PERCENTAGE }, borders: noBorders, children: headText }),
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                borders: noBorders,
                verticalAlign: VerticalAlign.TOP,
                children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: "png", data: emblemPng, transformation: { width: 110, height: 110 } })] })],
              }),
            ],
          }),
        ],
      })
    : null;

  const cell = (children: InstanceType<typeof Paragraph>[]) =>
    new TableCell({ borders, verticalAlign: VerticalAlign.CENTER, margins: { top: 160, bottom: 160, left: 120, right: 120 }, children });
  const leaders = r.leadership
    .filter((l) => l.title.trim() || l.names.trim())
    .flatMap((l, i) => [
      para([text(l.title, { size: 10 })], { center: true, before: i ? 200 : 0 }),
      ...l.names
        .split("\n")
        .filter((n) => n.trim())
        .map((n) => para([text(n.trim(), { size: 13 })], { center: true })),
    ]);
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: ["Период подачи отчётности", "Начальство организации", "Наименование отделов"].map((h) => cell([para([text(h, { size: 14 })], { center: true })])),
      }),
      new TableRow({
        children: [
          cell([para([text(period, { size: 15 })], { center: true })]),
          cell(leaders.length ? leaders : [para([])]),
          cell([para([text(departments, { size: 14 })], { center: true })]),
        ],
      }),
    ],
  });

  const lines = r.lines.flatMap((l) => {
    const url = safeUrl(l.proof);
    const proof = text("Док-ва", { size: 10, bold: true, color: url ? "1155CC" : "999999" });
    return [
      para([text(lineText(l), { size: 11 })], { center: true, before: 200 }),
      para([url ? new ExternalHyperlink({ link: url, children: [new TextRun({ text: "Док-ва", font: FONT, size: pt(10), bold: true, color: "1155CC", underline: {} })] }) : proof], {
        center: true,
      }),
    ];
  });

  const doc = new Document({
    creator: "Payout",
    title: `${r.title} ${short} ${period}`,
    sections: [
      {
        properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        children: [
          ...(header ? [header] : headText),
          new Paragraph({ spacing: { after: 120 } }),
          table,
          new Paragraph({
            pageBreakBefore: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
            children: [text(r.heading, { size: 20, bold: true, color: "595959" })],
          }),
          ...lines,
          para([text(r.signTitle, { size: 14, bold: true })], { center: true, before: 720 }),
          ...(sign.name ? [para([text(sign.name, { size: 13, color: "666666" })], { center: true, before: 80 })] : []),
          ...(signaturePng
            ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 40 }, children: [new ImageRun({ type: "png", data: signaturePng.data, transformation: { width: signaturePng.width, height: signaturePng.height } })] })]
            : sign.sign
              ? [para([text(sign.sign, { size: 13, color: "666666" })], { center: true, before: 80 })]
              : []),
          para([text(`Итог по премиям: ${r.bonusTotal.trim() || "…"}`, { size: 14, bold: true })], { center: true, before: 120 }),
        ],
      },
    ],
  });
  return Packer.toBlob(doc);
}

/** Эмблема (data URL любого формата) → PNG для Word. */
export async function emblemToPng(dataUrl: string): Promise<Uint8Array> {
  const img = await new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => fail(new Error("Эмблема не читается"));
    i.src = dataUrl;
  });
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function downloadReportDocx(input: Omit<ReportDocxInput, "emblemPng" | "signaturePng"> & { emblem?: string }) {
  const emblemPng = input.emblem ? await emblemToPng(input.emblem).catch(() => undefined) : undefined;
  const { sign } = splitSignName(input.report.signName);
  const { signaturePng: draw } = await import("@/components/Signature");
  const signaturePng = sign ? await draw(sign, `${input.short}|${input.start}`).catch(() => null) : null;
  const blob = await buildReportDocx({ ...input, emblemPng, signaturePng });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${input.short}_отчёт_${reportPeriod(input.start).replace(/ /g, "")}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
