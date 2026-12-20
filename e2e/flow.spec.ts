import { expect, test, type Page } from "@playwright/test";

async function startQuote(page: Page, scenario = "none") {
  await page.goto("/");
  await expect(page.getByTestId("sim-banner")).toContainText("Simulación: no se mueven fondos");
  await page.getByTestId("btn-connect-demo").click();
  await expect(page.getByTestId("wallets-connected")).toBeVisible();
  await page.getByTestId("input-amount").fill("100000");
  await page.getByTestId("btn-fill-breb").click();
  await page.getByTestId("select-scenario").selectOption(scenario);
  await page.getByTestId("btn-quote").click();
  await expect(page.getByTestId("quote-card")).toBeVisible();
}

async function reachStellarVerification(page: Page) {
  await page.getByTestId("btn-confirm-swap").click();
  await expect(page.getByTestId("btn-bridge-complete")).toBeVisible();
  await page.getByTestId("btn-bridge-complete").click();
  await expect(page.getByTestId("btn-stellar-verify")).toBeVisible();
}

test("demo flow completes through receipt with simulation banner visible", async ({ page }) => {
  await startQuote(page);
  await reachStellarVerification(page);
  await page.getByTestId("btn-stellar-verify").click();
  await expect(page.getByTestId("stellar-verified")).toBeVisible();
  await page.getByTestId("btn-fill-breb-retry").click();
  await page.getByTestId("btn-authorize-withdrawal").click();
  await expect(page.getByTestId("btn-provider-status")).toBeVisible();
  await page.getByTestId("btn-provider-status").click();
  await expect(page.getByTestId("receipt-card")).toHaveAttribute("data-state", "paid");
  await expect(page.getByTestId("receipt-card")).toContainText("SIMULADO");
  await expect(page.getByTestId("sim-banner")).toBeVisible();
});

test("wrong USDC issuer does not mark Stellar funds as received", async ({ page }) => {
  await startQuote(page, "wrong-issuer");
  await reachStellarVerification(page);
  await page.getByTestId("btn-stellar-verify").click();
  await expect(page.getByTestId("stellar-rejected")).toBeVisible();
  await expect(page.getByTestId("stellar-rejected")).toContainText("No se acredita como recibido");
  await expect(page.getByTestId("stellar-card")).toContainText("Puente en curso");
  await expect(page.getByTestId("breb-card")).toHaveCount(0);
});

test("expired quote warns and can be requoted", async ({ page }) => {
  await startQuote(page);
  await page.getByTestId("btn-force-expire").click();
  await expect(page.getByTestId("quote-expired-alert")).toBeVisible();
  await expect(page.getByTestId("btn-confirm-swap")).toHaveCount(0);
  await page.getByTestId("btn-requote").click();
  await expect(page.getByTestId("quote-card")).toBeVisible();
  await expect(page.getByTestId("quote-expired-alert")).toHaveCount(0);
  await expect(page.getByTestId("btn-confirm-swap")).toBeEnabled();
});

test("bridge completion without a Stellar payment does not mark USDC received", async ({ page }) => {
  await startQuote(page, "no-receipt");
  await reachStellarVerification(page);
  await page.getByTestId("btn-stellar-verify").click();
  await expect(page.getByTestId("stellar-rejected")).toBeVisible();
  await expect(page.getByTestId("stellar-rejected")).toContainText("No se acredita como recibido");
  await expect(page.getByTestId("stellar-card")).toContainText("Puente en curso");
});

test("reload resumes a pending withdrawal", async ({ page }) => {
  await startQuote(page);
  await reachStellarVerification(page);
  await page.getByTestId("btn-stellar-verify").click();
  await expect(page.getByTestId("stellar-verified")).toBeVisible();
  await page.getByTestId("btn-fill-breb-retry").click();
  await page.getByTestId("btn-authorize-withdrawal").click();
  await expect(page.getByTestId("btn-provider-status")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("breb-pending")).toBeVisible();
  await expect(page.getByTestId("withdrawal-ticket")).toBeVisible();
  await expect(page.getByTestId("sim-banner")).toBeVisible();
});

test("cancelled demo signature does not confirm the swap", async ({ page }) => {
  await startQuote(page);
  await page.getByTestId("btn-arm-cancel-signature").click();
  await page.getByTestId("btn-confirm-swap").click();
  await expect(page.getByTestId("flow-error")).toContainText("Firma cancelada");
  await expect(page.getByTestId("btn-confirm-swap")).toBeVisible();
  await expect(page.getByTestId("btn-bridge-complete")).toHaveCount(0);
  await expect(page.getByTestId("sim-banner")).toBeVisible();
});
