import { describe, expect, it } from "vitest";
import { turnTime, verificationReserveMs } from "./verification.ts";

describe("the time a run has left for turns", () => {
  it("holds back the verification and counts two suite runs for a turn that edits", () => {
    const time = turnTime(
      Date.now() + 2_000_000,
      { reserveMs: (ms = 0) => 4 * ms },
      250_000,
      2_700_000,
    );
    expect(Math.round(time.leftMs / 1000)).toBe(1000);
    expect(time).toMatchObject({ wallMs: 2_700_000, checkedMs: 500_000 });
    expect(turnTime(0, { reserveMs: () => 0 }, 0, null).wallMs).toBe(Number.POSITIVE_INFINITY);
  });
});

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
