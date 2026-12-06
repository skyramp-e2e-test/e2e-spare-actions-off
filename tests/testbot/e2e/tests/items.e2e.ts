// Items page: every item the app holds is listed as its own entry, labelled with the item's name.
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, checkRequestPayload, newSkyrampPlaywrightPage } from "@skyramp/skyramp";

const baseUrl = process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";

type Item = { id: number; name: string; created_at: string };

function runId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function uiCredentials(): { username: string; password: string } {
  const username = process.env.SKYRAMP_UI_USERNAME;
  const password = process.env.SKYRAMP_UI_PASSWORD;
  if (!username || !password) {
    throw new Error("SKYRAMP_UI_USERNAME and SKYRAMP_UI_PASSWORD must be set to sign in");
  }
  return { username, password };
}

async function createItem(request: APIRequestContext, name: string): Promise<Item> {
  const res = await request.post(`${baseUrl}/api/items`, { data: { name } });
  expect(res.status()).toBe(201);
  const item = (await res.json()) as Item;
  expect(item.name).toBe(name);
  return item;
}

async function apiItemNames(request: APIRequestContext): Promise<string[]> {
  const res = await request.get(`${baseUrl}/api/items`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as Item[]).map((item) => item.name);
}

async function signIn(page: Page): Promise<void> {
  const { username, password } = uiCredentials();
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${username}`);
}

function itemEntries(page: Page) {
  return page.getByTestId("items-list").getByTestId("item");
}

test("Items page lists every item by its name, in the API's order", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const id = runId();
  const alpha = `Alpha ${id}`;
  const beta = `Beta ${id}`;
  await createItem(request, alpha);
  await createItem(request, beta);

  await signIn(page);
  await expect(page.getByTestId("items-list")).toBeVisible();

  const names = await apiItemNames(request);
  expect(names.slice(-2)).toEqual([alpha, beta]);
  await expect(itemEntries(page)).toHaveCount(names.length);
  const entries = itemEntries(page);
  // The two items this test made are the last two entries, Alpha then Beta.
  await expect(entries.filter({ hasText: alpha })).toHaveText([alpha]);
  await expect(entries.filter({ hasText: beta })).toHaveText([beta]);
  // Every entry reads the name of the API item at the same index; none is blank or "undefined".
  await expect(entries).toHaveText(names);
  for (const text of await entries.allTextContents()) {
    expect(text).not.toBe("");
    expect(text).not.toBe("undefined");
  }
});

test("Adding an item shows it as the new last entry labelled with its name", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const id = runId();
  await createItem(request, `Alpha ${id}`);
  const gamma = `Gamma ${id}`;

  await signIn(page);
  const before = await apiItemNames(request);
  await expect(itemEntries(page)).toHaveCount(before.length);
  await expect.soft(itemEntries(page)).toHaveText(before);

  const responsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/items") && res.request().method() === "POST",
  );
  await page.getByLabel("New item").fill(gamma);
  await page.getByRole("button", { name: "Add item" }).click();
  const response = await responsePromise;
  checkRequestPayload(response.request().postDataJSON(), { name: gamma });
  expect(response.status()).toBe(201);

  await expect(page.getByTestId("item-error")).toBeHidden();
  await expect(page.getByLabel("New item")).toHaveValue("");
  await expect(itemEntries(page)).toHaveCount(before.length + 1);
  await expect.soft(itemEntries(page).filter({ hasText: gamma })).toHaveText([gamma]);
  // The entries that were there before keep their names.
  await expect.soft(itemEntries(page)).toHaveText([...before, gamma]);

  await page.goto(`${baseUrl}/items`);
  await expect(itemEntries(page)).toHaveCount(before.length + 1);
  await expect(itemEntries(page)).toHaveText([...before, gamma]);
});

test("Signed-in user sees their items by name and adds a new one", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const { username } = uiCredentials();
  const id = runId();
  const alpha = `Alpha ${id}`;
  const beta = `Beta ${id}`;
  const gamma = `Gamma ${id}`;
  await createItem(request, alpha);
  await createItem(request, beta);
  let countAfterAdd = 0;

  await test.step("1. Sign in at /login and land on /items", async () => {
    await signIn(page);
    await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${username}`);
  });

  await test.step("2. The Items list shows each item by name", async () => {
    const names = await apiItemNames(request);
    expect.soft(names.slice(-2)).toEqual([alpha, beta]);
    await expect.soft(itemEntries(page)).toHaveCount(names.length);
    await expect.soft(itemEntries(page)).toHaveText(names);
  });

  await test.step("3. Add Gamma through the New item form", async () => {
    const before = await apiItemNames(request);
    const responsePromise = page.waitForResponse(
      (res) => res.url().endsWith("/api/items") && res.request().method() === "POST",
    );
    await page.getByLabel("New item").fill(gamma);
    await page.getByRole("button", { name: "Add item" }).click();
    const response = await responsePromise;
    checkRequestPayload(response.request().postDataJSON(), { name: gamma });
    countAfterAdd = before.length + 1;
    await expect.soft(page.getByLabel("New item")).toHaveValue("");
    await expect.soft(page.getByTestId("item-error")).toBeHidden();
    await expect.soft(itemEntries(page)).toHaveCount(countAfterAdd);
    await expect.soft(itemEntries(page).filter({ hasText: gamma })).toHaveText([gamma]);
  });

  await test.step("4. After a reload the list still shows every item by name", async () => {
    await page.reload();
    await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${username}`);
    const names = await apiItemNames(request);
    expect(names.slice(-3)).toEqual([alpha, beta, gamma]);
    await expect(itemEntries(page)).toHaveCount(countAfterAdd);
    await expect(page.getByLabel("New item")).toHaveValue("");
    await expect(page.getByTestId("item-error")).toBeHidden();
    await expect(itemEntries(page)).toHaveText(names);
  });
});
