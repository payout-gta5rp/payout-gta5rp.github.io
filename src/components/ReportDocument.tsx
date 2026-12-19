import { Signature } from "@/components/Signature";
import { lineText, reportPeriod, safeUrl, type ReportData } from "@/lib/report";
import { splitSignName } from "@/lib/signature";

/**
 * Отчёт губернатору в виде листа документа: так он выглядит в .docx и по публичной ссылке.
 * Светлый «бумажный» лист — его удобно читать и печатать.
 */
export function ReportDocument({
  report: r,
  start,
  short,
  departments,
  emblem,
}: {
  report: ReportData;
  start: string;
  short: string;
  departments: string;
  emblem?: string;
}) {
  const period = reportPeriod(start);
  const sign = splitSignName(r.signName);
  return (
    <article className="report-paper mx-auto w-full max-w-[720px] rounded-xl bg-[#fbfaf7] px-6 py-8 text-[#1d1f24] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)] sm:px-12 sm:py-12 print:max-w-none print:rounded-none print:shadow-none">
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <div className="text-[15px] text-[#555]">{r.title}</div>
          <div className="mt-1 text-[34px] font-semibold leading-none tracking-tight">{short}</div>
          <div className="mt-1.5 text-[12px] text-[#666]">{period}</div>
          {r.addressee.trim() && <div className="mt-4 text-[19px] font-bold">{r.addressee}</div>}
        </div>
        {emblem && <img src={emblem} alt="" className="size-24 shrink-0 object-contain sm:size-28" />}
      </header>

      <table className="mt-6 w-full border-collapse text-center text-[14px]">
        <thead>
          <tr>
            {["Период подачи отчётности", "Начальство организации", "Наименование отделов"].map((h) => (
              <th key={h} className="w-1/3 border border-[#2b2d33] px-3 py-3 font-normal text-[15px]">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-[#2b2d33] px-3 py-4 text-[16px]">{period}</td>
            <td className="border border-[#2b2d33] px-3 py-4">
              {r.leadership
                .filter((l) => l.title.trim() || l.names.trim())
                .map((l) => (
                  <div key={l.id} className="mb-3 last:mb-0">
                    <div className="text-[12px] text-[#555]">{l.title}</div>
                    {l.names
                      .split("\n")
                      .filter((n) => n.trim())
                      .map((n, i) => (
                        <div key={i} className="text-[15px] leading-snug">
                          {n}
                        </div>
                      ))}
                  </div>
                ))}
            </td>
            <td className="border border-[#2b2d33] px-3 py-4 text-[15px]">{departments}</td>
          </tr>
        </tbody>
      </table>

      <h2 className="mx-auto mt-10 max-w-[520px] text-center text-[22px] font-bold leading-tight text-[#4a4c52]">{r.heading}</h2>
      <ul className="mt-6 space-y-3.5 text-center text-[14px]">
        {r.lines.map((l) => {
          const url = safeUrl(l.proof);
          return (
            <li key={l.id}>
              <div>{lineText(l)}</div>
              {url ? (
                <a href={url} target="_blank" rel="noreferrer noopener" className="text-[12px] font-semibold text-[#2456c9] underline">
                  Док-ва
                </a>
              ) : (
                <span className="text-[12px] font-semibold text-[#b0b0b0]">Док-ва</span>
              )}
            </li>
          );
        })}
      </ul>

      <footer className="mt-12 border-t border-[#e4e1d8] pt-8 text-center">
        <div className="text-[18px] font-bold">{r.signTitle}</div>
        {sign.name && <div className="mt-1 text-[16px] text-[#666]">{sign.name}</div>}
        {sign.sign && <Signature text={sign.sign} doc={`${short}|${start}`} className="mt-1 inline-block" />}
        <div className="mt-2 text-[17px] font-bold">Итог по премиям: {r.bonusTotal.trim() || "…"}</div>
      </footer>
    </article>
  );
}
