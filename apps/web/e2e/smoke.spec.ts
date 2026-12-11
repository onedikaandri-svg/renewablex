import { expect, test } from "@playwright/test";

test.describe("RenewableX Browser E2E Smoke", () => {
  test("quick PV screening renders, submits via proxy, and toggles theme without console errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.route("**/v1/pv/preliminary", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          engine_version: "0.8.0",
          methodology_version: "0.3.0",
          calculated_at: "2026-12-09T00:00:00Z",
          scope: "preliminary_pv_screening",
          currency_code: "IDR",
          net_specific_yield_kwh_per_kwp_year: 1450,
          year_1_energy_kwh: 725000,
          npv_amount: 1250000000,
          project_irr_fraction: 0.145,
          irr_status: "ok",
          simple_payback_years: 6.4,
          payback_status: "recovered",
          annual_results: [
            {
              year: 1,
              energy_kwh: 725000,
              revenue: 1047625000,
              opex: 86250000,
              cash_flow: 961375000,
              cumulative_cash_flow: -4788625000,
            },
          ],
          warnings: [],
          warning_codes: [],
          disclaimer: "Preliminary screening estimate.",
        }),
      });
    });

    await page.route("**/v1/pv/sensitivity", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          engine_version: "0.8.0",
          methodology_version: "0.3.0",
          calculated_at: "2026-12-09T00:00:00Z",
          currency_code: "IDR",
          base: {
            npv_amount: 1250000000,
            project_irr_fraction: 0.145,
            irr_status: "ok",
            simple_payback_years: 6.4,
            payback_status: "recovered",
          },
          variables: [],
        }),
      });
    });

    await page.goto("/");
    await expect(page.locator("h1")).toBeVisible();

    const submitBtn = page
      .getByRole("button", { name: /Calculate Estimate|Hitung Estimasi|試算を実行/i })
      .first();
    await submitBtn.click();
    await expect(page.locator("#h-out")).toBeVisible();
    await expect(page.locator("body")).toContainText(/725[.,]000/);

    const darkBtn = page.getByRole("button", { name: /Dark theme|Tema Gelap/i });
    await darkBtn.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    expect(errors).toEqual([]);
  });

  test("hybrid studio, guide, and login pages load cleanly", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/hybrid/guide");
    await expect(page.locator("h1")).toBeVisible();

    await page.goto("/login");
    await expect(page.locator("h1")).toBeVisible();

    await page.goto("/hybrid");
    await expect(page.locator("h1")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("mobile 360px viewport has no horizontal overflow on / and /hybrid/guide", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });

    for (const path of ["/", "/hybrid/guide"]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Horizontal overflow detected at ${path}`).toBe(false);
    }
  });

  test("engine proxy rejects non-v1 and traversal paths with 400", async ({ request }) => {
    const resHealth = await request.get("/api/engine/health");
    expect(resHealth.status()).toBe(400);
    const bodyHealth = await resHealth.json();
    expect(bodyHealth.detail[0].code).toBe("invalid_engine_proxy_path");

    const resTraversal = await request.get("/api/engine/v1/%2e%2e");
    expect([400, 404]).toContain(resTraversal.status());
  });
});
