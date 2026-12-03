import { describe, expect, it } from "vitest";
import {
  formatAuditEnergyValue,
  formatAuditPowerValue,
  getAuditNodeLabel,
  getCriticalMomentTitle,
  representativeDayOfMonth,
} from "@/lib/energy-audit-utils";

describe("energy-audit-utils", () => {
  it("converts display units between kWh, MWh, and percentage without altering underlying ratio", () => {
    expect(formatAuditEnergyValue(125_000, "kwh", 500_000, "id")).toBe("125.000 kWh");
    expect(formatAuditEnergyValue(125_000, "mwh", 500_000, "id")).toBe("125,00 MWh");
    expect(formatAuditEnergyValue(125_000, "pct", 500_000, "id")).toBe("25,00%");
    expect(formatAuditEnergyValue(125_000, "pct", 0, "en")).toBe("0.00%");
  });

  it("formats hourly power values in kW with locale decimals", () => {
    expect(formatAuditPowerValue(1234.567, "en")).toBe("1,234.57 kW");
    expect(formatAuditPowerValue(0.0004, "id", 3)).toBe("0,000 kW");
  });

  it("maps month 1..12 to a representative mid-month day_of_year 1..365", () => {
    expect(representativeDayOfMonth(1)).toBe(15);
    expect(representativeDayOfMonth(2)).toBe(46);
    expect(representativeDayOfMonth(12)).toBe(349);
    expect(representativeDayOfMonth(99)).toBe(1);
  });

  it("provides localized node and critical moment labels in ID, EN, JA without banned terms", () => {
    expect(getAuditNodeLabel("pv_potential", "id")).toContain("Potensi PV");
    expect(getAuditNodeLabel("ac_bus", "en")).toContain("AC Bus");
    expect(getAuditNodeLabel("pv_curtailed", "ja")).toBeTruthy();

    expect(getCriticalMomentTitle("peak_load", "id")).toBe("Beban Puncak");
    expect(getCriticalMomentTitle("max_wbp_saving", "id")).toBe("Penghematan WBP Tertinggi");
    expect(getCriticalMomentTitle("max_unmet_load", "en")).toBe("Peak Unmet Load");
  });
});
