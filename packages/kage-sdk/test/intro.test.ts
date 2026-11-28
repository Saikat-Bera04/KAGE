import { describe, expect, it } from "vitest";
import { renderFrame } from "../src/cli/intro/render.js";

describe("eclipse intro renderFrame", () => {
  it("matches snapshots at t = 0, 0.35, 0.7, 1.15 with color off", () => {
    const f0 = renderFrame(0, { width: 80, color: "none" });
    const f35 = renderFrame(0.35, { width: 80, color: "none" });
    const f70 = renderFrame(0.7, { width: 80, color: "none" });
    const f115 = renderFrame(1.15, { width: 80, color: "none" });

    expect(f0).toHaveLength(10);
    expect(f115).toHaveLength(10);
    expect(f115.join("\n")).toContain("kage");
    expect(f115.join("\n")).toContain("AI proposes. The rollup enforces.");

    expect(f0).toMatchSnapshot();
    expect(f35).toMatchSnapshot();
    expect(f70).toMatchSnapshot();
    expect(f115).toMatchSnapshot();
  });

  it("forms a crescent in the final frame (more lit pixels on lower-left than upper-right)", () => {
    const final = renderFrame(1.15, { width: 80, color: "none" });

    let lowerLeftLit = 0;
    let upperRightLit = 0;

    for (let row = 0; row < final.length; row++) {
      const line = final[row] ?? "";
      for (let col = 0; col < 28 && col < line.length; col++) {
        const ch = line[col]!;
        const litWeight = ch === "█" ? 2 : ch === "▀" || ch === "▄" ? 1 : 0;
        if (row >= 5 && col < 14) lowerLeftLit += litWeight;
        if (row < 5 && col >= 14) upperRightLit += litWeight;
      }
    }

    expect(lowerLeftLit).toBeGreaterThan(upperRightLit);
  });
});
