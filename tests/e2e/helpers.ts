import { expect, type Locator, type Page } from '@playwright/test';

/** docs/03 §layout viewports — five control sizes for i18n layout checks. */
export const VIEWPORTS = [
  { id: '360x640', width: 360, height: 640 },
  { id: '390x844', width: 390, height: 844 },
  { id: '412x915', width: 412, height: 915 },
  { id: '640x360', width: 640, height: 360 },
  { id: '844x390', width: 844, height: 390 },
] as const;

/** UI language buttons (src/i18n.ts uses code `vn` for Vietnamese, `<html lang>` uses `vi`). */
export const LANGS = [
  { id: 'vn', button: 'VI', htmlLang: 'vi' },
  { id: 'en', button: 'EN', htmlLang: 'en' },
  { id: 'ru', button: 'RU', htmlLang: 'ru' },
] as const;

const languageGroup = (scope: Locator) => scope.getByRole('group', { name: 'language' });

/** Dismiss the first-run onboarding guide when it is visible. */
export async function dismissOnboarding(page: Page): Promise<void> {
  const onboarding = page.getByTestId('onboarding-modal');
  // Software WebGL stalls animation frames during boot, which makes Playwright's
  // pointer/keyboard stability checks time out before dispatching. Dispatch the
  // Skip button's real DOM click inside a retry loop instead.
  await expect(async () => {
    if (await onboarding.isVisible().catch(() => false)) {
      await page
        .getByTestId('onboarding-skip')
        .evaluate((el: HTMLElement) => el.click())
        .catch(() => {});
    }
    await expect(onboarding).toHaveCount(0);
  }).toPass({ timeout: 20_000 });
}

/** Dismiss the boot dialog and land on the home screen, optionally selecting a language. */
export async function enterHome(page: Page, langButton?: string): Promise<void> {
  const htmlLang = LANGS.find((lang) => lang.button === langButton)?.htmlLang;
  await page.goto('/');
  // Boot unmounts on a timer (and can be slow under CI load), so retry once with a
  // fresh load instead of failing the whole online test on a boot-screen race.
  for (let attempt = 0; attempt < 2; attempt++) {
    const boot = page.getByTestId('boot-screen');
    await expect(boot).toBeVisible({ timeout: 20_000 });
    if (langButton) {
      await languageGroup(boot)
        .getByRole('button', { name: langButton, exact: true })
        // The dialog turns pointer-events:none as soon as it starts leaving, so an uncapped
        // pointer click would retry until the whole test budget is gone. Keyboard activation
        // runs the same handler without a hit test, and the boot keydown guard skips focused buttons.
        .press('Enter', { timeout: 5_000 })
        .catch(() => {});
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
      break;
    } catch (error) {
      if (attempt === 1) throw error;
      await page.reload();
    }
  }
  await dismissOnboarding(page);
  if (!langButton || !htmlLang) return;
  if ((await page.locator('html').getAttribute('lang')) === htmlLang) return;
  // The boot timer still won: finish the switch from the home settings menu, which has no
  // dismissal timer to beat, rather than reloading into the same race.
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await languageGroup(page.getByRole('menu')).getByRole('button', { name: langButton, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', htmlLang, { timeout: 10_000 });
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
