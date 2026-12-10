import { describe, expect, it } from "vitest";
import { nextActionCode } from "./actionCode";

const cfg = (codes: string[]) => ({
  short: "LSSD",
  departments: [{ id: "seb", name: "SEB", color: "#fff", mode: "points" as const }],
  actions: codes.map((code, i) => ({ id: String(i), code, name: "", short: "", group: "", points: 1 })),
});

describe("код нового действия", () => {
  it("в «Общем» — короткое название фракции и следующий номер", () => {
    expect(nextActionCode(cfg([]), "Общее")).toBe("LSSD-01");
    expect(nextActionCode(cfg(["LSSD-01", "lssd-07", "SEB-03"]), "Общее")).toBe("LSSD-08");
  });

  it("в блоке отдела — название отдела", () => {
    expect(nextActionCode(cfg(["SEB-03"]), "SEB / патруль")).toBe("SEB-04");
  });
});
