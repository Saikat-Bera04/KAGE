import { describe, expect, it } from "vitest";
import { parseFlags } from "../src/lib/env.js";
import { fmtUnits, short } from "../src/lib/narrate.js";

describe("cli lib", () => {
  it("formats token base units", () => {
    expect(fmtUnits(180_000_000n)).toBe("180");
    expect(fmtUnits(12_500_000n)).toBe("12.5");
    expect(fmtUnits(1n)).toBe("0.000001");
    expect(fmtUnits(0n)).toBe("0");
  });

  it("parses common flags", () => {
    expect(parseFlags([])).toEqual({ network: "diana", yes: false, log: true });
    expect(parseFlags(["--network", "local", "--yes", "--no-log"])).toEqual({
      network: "local",
      yes: true,
      log: false,
    });
    expect(() => parseFlags(["--network", "mainnet"])).toThrow(/diana or local/);
  });

  it("shortens hashes", () => {
    expect(short("0x" + "ab".repeat(32))).toBe("0xababab…abab");
    expect(short("0x1234")).toBe("0x1234");
  });
});
