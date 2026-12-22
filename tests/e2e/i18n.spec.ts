import { expect, test } from '@playwright/test';
import { enterHome, expectNoHorizontalOverflow, LANGS, VIEWPORTS } from './helpers.ts';

for (const vp of VIEWPORTS) {
  for (const lang of LANGS) {
    test.describe(`test-i18n-002 [req-cli-012] ${vp.id} / ${lang.id}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test('[req-cli-012][req-prod-005][ac-05] five control frames x vi/en/ru render without clipping', async ({ page }) => {
        await enterHome(page, lang.button);
        await expect(page.locator('html')).toHaveAttribute('lang', lang.id === 'vn' ? 'vi' : lang.id);
        await expectNoHorizontalOverflow(page);

        const start = page.locator('[data-start="true"]').first();
        await expect(start).toBeVisible();
        const box = await start.boundingBox();
        expect(box, 'primary action has no bounding box').not.toBeNull();
        if (box) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
          expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
        }

        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      });
    });
  }
}

test('test-i18n-001 [req-cli-011][req-prod-005] all three languages switch through the UI', async ({
  page,
}) => {
  for (const lang of LANGS) {
    await enterHome(page, lang.button);
    await expect(page.locator('html')).toHaveAttribute('lang', lang.id === 'vn' ? 'vi' : lang.id);
  }
});
