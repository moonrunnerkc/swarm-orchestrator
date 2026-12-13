import { describe, expect, it } from "vitest";
import { verificationReserveMs } from "./verification.ts";

describe("the time held back for final verification", () => {
  it("is the default while nothing has been timed and the suite is quick", () => {
    expect(verificationReserveMs(null, 0)).toBe(120_000);
    expect(verificationReserveMs(null, 2_000)).toBe(120_000);
  });

  it("covers the verification's runs of a suite that takes minutes, before one is timed", () => {
    // A four-minute suite: the default would end the run at the wall mid-verification.
    const reserve = verificationReserveMs(null, 240_000);
    expect(reserve).toBeGreaterThanOrEqual(3 * 240_000);
    expect(reserve).toBe(960_000);
  });

  it("follows the last verification once one has been timed, whatever the suite took", () => {
    expect(verificationReserveMs(400_000, 240_000)).toBe(600_000);
    expect(verificationReserveMs(1_000, 240_000)).toBe(30_000);
  });
});
