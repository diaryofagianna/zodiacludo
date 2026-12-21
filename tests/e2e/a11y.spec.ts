import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { enterHome, startBotMatch } from './helpers.ts';

/** WCAG 2.1 AA gate: zero serious/critical axe violations on the main v1.0 screens. */
async function expectNoSeriousAxe(page: import('@playwright/test').Page, screen: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  mkdirSync('reports', { recursive: true });
  writeFileSync(`reports/axe-${screen.replace(/\s+/g, '-')}.json`, JSON.stringify(results.violations, null, 2));
  const blocking = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical'
  );
  const detail = blocking
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    .join('\n');
  expect(blocking, `${screen} axe serious/critical violations:\n${detail}`).toEqual([]);
}

test('test-a11y-001 [req-cli-008][req-prod-006][ac-06] axe clean on home screen', async ({ page }) => {
  await enterHome(page);
  await expectNoSeriousAxe(page, 'home');
});

test('test-a11y-001 [req-cli-008][req-prod-006][ac-06] axe clean on bot match screen', async ({
  page,
}) => {
  await enterHome(page);
  await startBotMatch(page);
  await expectNoSeriousAxe(page, 'bot match');
});

test('test-a11y-001 [req-prod-006][ac-06] interactive targets are at least 44x44 px', async ({
  page,
}) => {
  await enterHome(page);
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, [role="button"]'))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width < 44 || rect.height < 44) {
        out.push(
          `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24) ?? ''}] ${Math.round(rect.width)}x${Math.round(rect.height)}`
        );
      }
    }
    return out;
  });
  expect(small, `touch targets below 44x44:\n${small.join('\n')}`).toEqual([]);
});
