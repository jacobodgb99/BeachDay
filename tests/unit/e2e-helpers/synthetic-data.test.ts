// The synthetic Open-Meteo days (stormy, marine-null) that the e2e mock serves must be accepted by the app's own normaliser: a mock the
// app rejects ("unexpected units") only tests the error screen. Run here, in milliseconds, so a drifted unit string fails before a browser starts.
import { describe, expect, it } from "vitest";
import beaches from "../../../public/data/beaches.json";
import { normaliseForecast } from "../../../src/api/openMeteo.ts";
import { syntheticForecast, syntheticMarine } from "../../e2e/helpers/open-meteo.ts";

describe("synthetic Open-Meteo scenarios are valid for src/api/openMeteo.ts", () => {
  for (const scenario of ["normal", "stormy", "marineNull"] as const) {
    it(`${scenario}: normalises to seven days`, () => {
      const f = normaliseForecast(syntheticForecast(25.78, -80.13, scenario, "2026-12-15"), syntheticMarine(25.7917, -80.125, scenario, "2026-12-15"), beaches[0] as never, "2026-12-15T14:00:00Z");
      expect(f.days.length).toBe(7);
    });
  }
  it("a unit the app does not expect is refused (the guard these tests rely on)", () => {
    const bad = syntheticForecast(25.78, -80.13, "normal", "2026-12-15") as { hourly_units: Record<string, string> };
    bad.hourly_units["wind_speed_10m"] = "km/h";
    expect(() => normaliseForecast(bad, null, beaches[0] as never, "2026-12-15T14:00:00Z")).toThrow(/unexpected units/);
  });
});
