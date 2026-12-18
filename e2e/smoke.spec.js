const { test, expect } = require('@playwright/test');

test('the page opens', async ({ page }) => {
  const response = await page.goto('/');
  expect(response.ok()).toBeTruthy();
  await expect(page.locator('body')).toBeVisible();
});

test('the settings route answers', async ({ request }) => {
  const response = await request.get('/api/config');
  expect(response.status()).toBe(200);
});