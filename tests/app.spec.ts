import { expect, test } from '@playwright/test';

const app = (page: import('@playwright/test').Page) => page.locator('#app');

test('shows the live countdown with fireworks', async ({ page }) => {
  await page.goto('/?sound=0');
  await expect(app(page)).toHaveAttribute('data-renderer', /webgl2|canvas2d/);
  await expect(page.locator('.unit[data-unit="seconds"] .glyph').first()).toHaveText(/\d/);
  await expect(page).toHaveTitle(/Countdown to \d{4}|Happy New Year/);
  await expect(page.locator('#world-list .city')).not.toHaveCount(0);
  await expect(page.getByRole('button', { name: /preview|watch midnight/i })).toHaveCount(0);
});

test('one tap on Enter starts the show with sound on', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gate')).toBeVisible();
  await page.getByRole('button', { name: 'Enter', exact: true }).click();
  await expect(page.locator('#gate')).toHaveCount(0);
  await expect(app(page)).toHaveClass(/sound-on/);
  await expect(page.locator('#hint')).toHaveClass(/show/);
});

test('preview runs through the final seconds into the celebration', async ({ page }) => {
  await page.goto('/?preview=4&sound=0');
  await expect(app(page)).toHaveAttribute('data-phase', 'final-ten');
  await expect(page.locator('#preview-bar')).toBeVisible();
  await expect(app(page)).toHaveAttribute('data-phase', 'celebration', { timeout: 10_000 });
  await expect(page).toHaveTitle(/Happy New Year \d{4}!/);
  await expect(page.locator('#hny-year')).toHaveAttribute('aria-label', /^\d{4}$/);
  await page.getByRole('button', { name: 'Back to live' }).click();
  await expect(page.locator('#preview-bar')).toBeHidden();
});

test('personal links greet the recipient by name', async ({ page }) => {
  await page.goto('/?preview=3&sound=0&to=Maria&from=Kyle');
  await expect(page.locator('#personal')).toHaveText('Kyle is counting down with you, Maria');
  await expect(page.locator('#hny-personal')).toHaveText('To Maria, with love from Kyle', { timeout: 10_000 });
});

test('embed mode is compact and links to the full experience', async ({ page }) => {
  await page.goto('/?embed=1');
  await expect(app(page)).toHaveClass(/is-embed/);
  await expect(page.locator('#gate')).toHaveCount(0);
  await expect(page.locator('.world')).toBeHidden();
  await expect(page.locator('#btn-open')).toBeVisible();
});

test('share and embed dialogs build working links', async ({ page }) => {
  await page.goto('/?sound=0');
  await page.getByRole('button', { name: 'Share' }).click();
  await page.getByPlaceholder('Their name').fill('Ana');
  await page.getByPlaceholder('Your name').fill('Kyle');
  await expect(page.locator('#share-link')).toHaveValue(/\?to=Ana&from=Kyle$/);
  await page.locator('#share-fixed').check();
  await expect(page.locator('#share-link')).toHaveValue(/&tz=/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Embed on a website' }).click();
  await expect(page.locator('#embed-code')).toHaveValue(/<iframe src="[^"]+\?embed=1"/);
});
