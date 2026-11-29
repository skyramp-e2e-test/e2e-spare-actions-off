// Items page: each item is listed by its name.
// Drafted with the Skyramp walk helper (add-item flow), then strengthened.
// The app has no endpoint to delete items, so the items these tests add stay in the app;
// every name carries a run-unique suffix so the tests find exactly what they made.
import type { APIRequestContext, Page } from '@playwright/test';
import { test, checkRequestPayload, expect, getBaseUrl, newSkyrampPlaywrightPage } from '@skyramp/skyramp';

const pageTimeout = 15000;
const baseUrl = getBaseUrl('SKYRAMP_TEST_BASE_URL', 'http://localhost:3000');

test.use({ viewport: { width: 1280, height: 900 } });

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

type Item = { id: number; name: string; created_at: string };

async function apiItemNames(request: APIRequestContext): Promise<string[]> {
  const res = await request.get(`${baseUrl}/api/items`);
  expect(res.status()).toBe(200);
  const items = (await res.json()) as Item[];
  return items.map((item) => item.name);
}

async function createItem(request: APIRequestContext, name: string): Promise<Item> {
  const res = await request.post(`${baseUrl}/api/items`, { data: { name } });
  expect(res.status()).toBe(201);
  const item = (await res.json()) as Item;
  expect(item.name).toBe(name);
  return item;
}

/** Opens /items and waits until the page has fetched the item list. */
async function openItemsPage(page: Page): Promise<void> {
  const listLoaded = page.waitForResponse(
    (res) => res.url().endsWith('/api/items') && res.request().method() === 'GET',
  );
  await page.goto(`${baseUrl}/items`);
  await listLoaded;
}

/** Adds an item through the page form and returns the POST /api/items response. */
async function addItemThroughForm(page: Page, typed: string) {
  await page.getByLabel('New item').fill(typed);
  const created = page.waitForResponse(
    (res) => res.url().endsWith('/api/items') && res.request().method() === 'POST',
  );
  const reloaded = page.waitForResponse(
    (res) => res.url().endsWith('/api/items') && res.request().method() === 'GET',
  );
  await page.getByRole('button', { name: 'Add item' }).click();
  const response = await created;
  checkRequestPayload(response.request().postDataJSON(), { name: typed });
  expect(response.status()).toBe(201);
  await reloaded;
  return response;
}

const listEntries = (page: Page) => page.getByTestId('items-list').getByTestId('item');

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(pageTimeout);
});

test('lists every stored item by its name, in id order, on load', async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const suffix = unique();
  const alpha = `Alpha ${suffix}`;
  const beta = `Beta ${suffix}`;
  await createItem(request, alpha);
  await createItem(request, beta);

  await openItemsPage(page);
  const names = await apiItemNames(request);
  expect(names).toEqual(expect.arrayContaining([alpha, beta]));

  const entries = listEntries(page);
  // One entry per stored item, each reading that item's name, in the API's (id) order.
  await expect(entries).toHaveText(names);
  // The two seeded items are shown as their own entries, Alpha before Beta.
  await expect(page.getByTestId('items-list').getByText(alpha, { exact: true })).toHaveCount(1);
  await expect(page.getByTestId('items-list').getByText(beta, { exact: true })).toHaveCount(1);
  const texts = await entries.allTextContents();
  expect(texts.indexOf(alpha)).toBeLessThan(texts.indexOf(beta));
  // No entry is empty.
  await expect(entries.filter({ hasNotText: /\S/ })).toHaveCount(0);
});

test('an item added through the form appears last, showing the trimmed name', async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const name = `Lamp ${unique()}`;

  await openItemsPage(page);
  const namesBefore = await apiItemNames(request);
  const before = namesBefore.length;

  await addItemThroughForm(page, `  ${name}  `);

  const entries = listEntries(page);
  await expect(entries).toHaveCount(before + 1);
  await expect(entries).toHaveText([...namesBefore, name]);
  await expect(page.getByLabel('New item')).toHaveValue('');
  await expect(page.getByTestId('item-error')).toBeHidden();
  expect((await apiItemNames(request)).at(-1)).toBe(name);
});

test('items saved earlier still show their names after reloading the page', async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const name = `Reload ${unique()}`;

  await openItemsPage(page);
  await addItemThroughForm(page, name);

  const listLoaded = page.waitForResponse(
    (res) => res.url().endsWith('/api/items') && res.request().method() === 'GET',
  );
  await page.reload();
  await listLoaded;

  const names = await apiItemNames(request);
  expect(names.at(-1)).toBe(name);
  const entries = listEntries(page);
  await expect(entries).toHaveText(names);
  await expect(page.getByTestId('items-list').getByText(name, { exact: true })).toHaveCount(1);
  await expect(entries.filter({ hasNotText: /\S/ })).toHaveCount(0);
});

test('signs in, adds an item and sees it listed by name on the Items page', async ({ page, request }) => {
  test.setTimeout(90000);
  page = newSkyrampPlaywrightPage(page);
  const email = process.env.SKYRAMP_UI_USERNAME as string;
  const password = process.env.SKYRAMP_UI_PASSWORD as string;
  const name = `Desk Lamp ${unique()}`;
  let countBefore = 0;

  await test.step('1. sign in on /login and land on /items', async () => {
    await page.goto(`${baseUrl}/login`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    const listLoaded = page.waitForResponse(
      (res) => res.url().endsWith('/api/items') && res.request().method() === 'GET',
    );
    await page.getByTestId('login-submit').click();
    await expect(page).toHaveURL(/\/items$/);
    await listLoaded;
    await expect(page.getByTestId('user-status')).toHaveText(`Signed in as ${email}`);
  });

  await test.step('2. the list shows every stored item by name, in id order', async () => {
    const names = await apiItemNames(request);
    countBefore = names.length;
    await expect.soft(listEntries(page)).toHaveText(names);
  });

  await test.step('3. add an item through the form; it appears last by its name', async () => {
    await addItemThroughForm(page, name);
    const entries = listEntries(page);
    await expect.soft(entries).toHaveCount(countBefore + 1);
    await expect.soft(page.getByTestId('items-list').getByText(name, { exact: true })).toHaveCount(1);
    await expect.soft(page.getByLabel('New item')).toHaveValue('');
    await expect.soft(page.getByTestId('item-error')).toBeHidden();
  });

  await test.step('4. after a reload the item is still listed by its name', async () => {
    const listLoaded = page.waitForResponse(
      (res) => res.url().endsWith('/api/items') && res.request().method() === 'GET',
    );
    await page.reload();
    await listLoaded;
    const names = await apiItemNames(request);
    expect(names.at(-1)).toBe(name);
    const entries = listEntries(page);
    await expect(page.getByTestId('user-status')).toHaveText(`Signed in as ${email}`);
    await expect(entries).toHaveCount(names.length);
    await expect(entries).toHaveText(names);
    await expect(page.getByTestId('items-list').getByText(name, { exact: true })).toHaveCount(1);
    await expect(entries.filter({ hasNotText: /\S/ })).toHaveCount(0);
    await expect(page.getByTestId('item-error')).toBeHidden();
    await expect(page.getByLabel('New item')).toHaveValue('');
  });
});
