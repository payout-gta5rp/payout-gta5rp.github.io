import { describe, expect, it } from "vitest";
import { selectBranding } from "./branding";

describe("оформление", () => {
  it("селектор отдаёт тот же объект при каждом вызове (иначе React уходит в бесконечную перерисовку)", () => {
    const loading = { status: "loading", orgs: [], orgId: null };
    expect(selectBranding(loading)).toBe(selectBranding(loading));
    const noBranding = { status: "ready", orgs: [{ id: "a" }], orgId: "a" };
    expect(selectBranding(noBranding)).toBe(selectBranding(noBranding));
    const b = { theme: "sheriff" as const };
    expect(selectBranding({ status: "ready", orgs: [{ id: "a", branding: b }], orgId: "a" })).toBe(b);
    expect(selectBranding({ status: "off", orgs: [], orgId: null })).toBeNull();
  });
});
