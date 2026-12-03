/**
 * Хранение отчётов губернатору: в облаке — таблица week_reports (пишет лидер),
 * в локальном режиме — этот браузер. Отчёт новой недели собирается из прошлого
 * (та же структура, пустые цифры) и сохраняется только после первой правки.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { sb } from "@/cloud/client";
import { currentOrg, useCloud } from "@/cloud/session";
import { useStore } from "@/store";
import { defaultReport, nextReport, type ReportData } from "./report";

const useLocalReports = create<{ byWeek: Record<string, ReportData>; put: (start: string, r: ReportData) => void }>()(
  persist((set) => ({ byWeek: {}, put: (start, r) => set((s) => ({ byWeek: { ...s.byWeek, [start]: r } })) }), { name: "payout:reports" }),
);

const cloudOn = () => useCloud.getState().status !== "off";

async function fetchReport(start: string): Promise<{ own: ReportData | null; prev: ReportData | null }> {
  if (!cloudOn()) {
    const all = useLocalReports.getState().byWeek;
    const prevKey = Object.keys(all).filter((k) => k < start).sort().pop();
    return { own: all[start] ?? null, prev: prevKey ? all[prevKey] : null };
  }
  const org = currentOrg()!.id;
  const [own, prev] = await Promise.all([
    sb().from("week_reports").select("data").eq("org_id", org).eq("week_start", start).maybeSingle(),
    sb().from("week_reports").select("data").eq("org_id", org).lt("week_start", start).order("week_start", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (own.error) throw new Error(own.error.message);
  return { own: (own.data?.data as ReportData) ?? null, prev: (prev.data?.data as ReportData) ?? null };
}

async function storeReport(start: string, data: ReportData) {
  if (!cloudOn()) return useLocalReports.getState().put(start, data);
  const org = currentOrg()!.id;
  const r = await sb().from("week_reports").upsert({ org_id: org, week_start: start, data, updated_at: new Date().toISOString() });
  if (r.error) throw new Error(r.error.message);
}

/** Отчёт недели: загрузка, черновик из прошлой недели, автосохранение правок. */
export function useWeekReport(start: string, canEdit: boolean) {
  const config = useStore((s) => s.config);
  const orgId = useCloud((s) => s.orgId);
  const [data, setData] = useState<ReportData | null>(null);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ start: string; data: ReportData } | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    try {
      await storeReport(p.start, p.data);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    fetchReport(start)
      .then(({ own, prev }) => alive && setData(own ?? (prev ? nextReport(prev) : defaultReport(config))))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
      void flush();
    };
    // config нужен только для черновика первого отчёта
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, orgId, flush]);

  const update = useCallback(
    (fn: (r: ReportData) => ReportData) => {
      if (!canEdit) return;
      setData((cur) => {
        if (!cur) return cur;
        const next = fn(cur);
        pending.current = { start, data: next };
        setSaved(false);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), 600);
        return next;
      });
    },
    [canEdit, start, flush],
  );

  return { data, update, saved, error };
}

/** Недели, за которые уже есть сохранённые отчёты (чтобы к ним можно было вернуться из списка). */
export function useReportWeeks(refreshKey: unknown): string[] {
  const orgId = useCloud((s) => s.orgId);
  const local = useLocalReports((s) => s.byWeek);
  const [cloud, setCloud] = useState<string[]>([]);
  const isCloud = useCloud((s) => s.status !== "off");
  useEffect(() => {
    if (!isCloud || !orgId) return;
    let alive = true;
    void sb()
      .from("week_reports")
      .select("week_start")
      .eq("org_id", orgId)
      .then((r) => alive && !r.error && setCloud((r.data as { week_start: string }[]).map((x) => x.week_start)));
    return () => {
      alive = false;
    };
  }, [isCloud, orgId, refreshKey]);
  return isCloud ? cloud : Object.keys(local);
}
