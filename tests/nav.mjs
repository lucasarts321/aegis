// The app's navigation, shared by the interface tests.
export function navigator(page) {
  const press = (scope, name) =>
    scope.getByRole("button", { name, exact: true }).click();
  /** go("Review", "Runs") or go("Edit run"): one tab per row. */
  async function go(...path) {
    for (const name of path) await press(page.getByRole("navigation"), name);
  }
  /** Press buttons in Setup, then return to Play. */
  async function setup(...buttons) {
    await page.locator(".status-chip").click();
    for (const name of buttons) {
      // The rarely needed controls are folded away.
      const more = page.locator(".setup .st-about:not([open]) summary");
      if (/^(Pause|Refresh|Record|Stop rec)/.test(name) && (await more.count()))
        await more.click();
      await press(page.locator(".setup"), name);
    }
    await go("Play");
  }
  /** Open one of Setup's dialogs and leave it open. */
  async function dialog(name) {
    await page.locator(".status-chip").click();
    await press(page.locator(".setup"), name);
  }
  return { go, setup, dialog };
}
