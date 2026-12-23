import { expect, type Page } from '@playwright/test';

/** docs/03 §layout viewports — five control sizes for i18n layout checks. */
export const VIEWPORTS = [
  { id: '360x640', width: 360, height: 640 },
  { id: '390x844', width: 390, height: 844 },
  { id: '412x915', width: 412, height: 915 },
  { id: '640x360', width: 640, height: 360 },
  { id: '844x390', width: 844, height: 390 },
] as const;

/** UI language buttons (src/i18n.ts uses code `vn` for Vietnamese). */
export const LANGS = [
  { id: 'vn', button: 'VI' },
  { id: 'en', button: 'EN' },
  { id: 'ru', button: 'RU' },
] as const;

/** Dismiss the boot dialog and land on the home screen, optionally selecting a language. */
export async function enterHome(page: Page, langButton?: string): Promise<void> {
  await page.goto('/');
  // Boot unmounts on a timer (and can be slow under CI load), so retry once with a
  // fresh load instead of failing the whole online test on a boot-screen race.
  for (let attempt = 0; attempt < 2; attempt++) {
    const boot = page.getByRole('dialog');
    await expect(boot).toBeVisible({ timeout: 20_000 });
    if (langButton) {
      await boot
        .getByRole('group', { name: 'language' })
        .getByRole('button', { name: langButton, exact: true })
        .click();
    }
    // Boot auto-dismisses on a timer; it may win the race and unmount the dialog mid-click.
    if (await boot.isVisible().catch(() => false)) {
      await boot
        .getByRole('button', { name: /Vào chơi|Enter|Войти/ })
        .click({ timeout: 2_000 })
        .catch(() => {});
    }
    try {
      await expect(page.locator('[data-start="true"]').first()).toBeVisible({ timeout: 30_000 });
      return;
    } catch (error) {
      if (attempt === 1) throw error;
      await page.reload();
    }
  }
}

/** Start a 2-seat bot match from home -> mode -> setup -> start match. */
export async function startBotMatch(page: Page): Promise<void> {
  await page.locator('[data-start="true"]').first().click();
  await expect(page.locator('[data-start="true"]').first()).toBeVisible();
  await page.locator('[data-start="true"]').first().click();
  await expect(
    page.getByRole('button', { name: /^Bắt đầu$|^Start match$|^Начать$/ }).first()
  ).toBeVisible();
  await page.getByRole('button', { name: /^Bắt đầu$|^Start match$|^Начать$/ }).first().click();
  await expect(page.getByRole('button', { name: /Tung xúc xắc|Roll dice|Бросить кости/ }).first()).toBeVisible({
    timeout: 30_000,
  });
}

/** Assert the document has no horizontal clipping at the current viewport. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - window.innerWidth,
    body: document.body.scrollWidth - window.innerWidth,
  }));
  expect(overflow.doc).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
}

/** Human-readable id used in test titles so the traceability script can parse tags. */
export function tags(...ids: string[]): string {
  return ids.map((id) => `[${id}]`).join('');
}
