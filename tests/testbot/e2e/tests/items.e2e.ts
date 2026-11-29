// Browser tests of the Items page (/items): every item the app has is listed by its name.
import type { APIRequestContext, Locator } from "@playwright/test";
import { test, expect, checkRequestPayload, newSkyrampPlaywrightPage } from "@skyramp/skyramp";

const apiUrl = process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";
const uiUrl = process.env.SKYRAMP_TEST_SERVICE_URL_UI || process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";

// Every item these tests create starts with this prefix, so they can be found (and removed) by name.
const uniqueName = (label: string) =>
  `Testbot items-page ${label} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

type Item = { id: number; name: string; created_at: string };

async function createItem(request: APIRequestContext, name: string): Promise<Item> {
  const res = await request.post(`${apiUrl}/api/items`, { data: { name } });
  expect(res.status()).toBe(201);
  const item = (await res.json()) as Item;
  expect(item.name).toBe(name);
  return item;
}

// The order of the list is what these checks read: the text of the entry the page shows last.
async function lastEntryText(entries: Locator): Promise<string | undefined> {
  const texts = await entries.allTextContents();
  return texts[texts.length - 1];
}

async function listItems(request: APIRequestContext): Promise<Item[]> {
  const res = await request.get(`${apiUrl}/api/items`);
  expect(res.status()).toBe(200);
  return (await res.json()) as Item[];
}

test.describe("Items page", () => {
  test.beforeEach(({ page }) => {
    page.setDefaultTimeout(15000);
  });

  test("lists every item by its name, in the order the API returns them", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const alpha = uniqueName("Alpha probe");
    const beta = uniqueName("Beta probe");
    await createItem(request, alpha);
    await createItem(request, beta);
    const names = (await listItems(request)).map((item) => item.name);

    await page.goto(`${uiUrl}/items`);
    const entries = page.getByTestId("items-list").getByTestId("item");
    await expect(entries).toHaveCount(names.length);
    await expect(entries).toHaveText(names);
  });

  test("shows one entry per item the API returns", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    await createItem(request, uniqueName("Count probe"));
    const items = await listItems(request);

    await page.goto(`${uiUrl}/items`);
    await expect(page.getByTestId("items-list").getByTestId("item")).toHaveCount(items.length);
  });

  test("shows a newly created item by its name and no blank entries", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const name = uniqueName("F1 visible");
    await createItem(request, name);

    await page.goto(`${uiUrl}/items`);
    const entries = page.getByTestId("items-list").getByTestId("item");
    await expect(entries).not.toHaveCount(0);
    await expect(entries.filter({ hasText: name })).toHaveText([name]);
    await expect(entries.filter({ hasNotText: /\S/ })).toHaveCount(0);
  });

  test("an item added with the form is listed by its name, before and after a reload", async ({ page }) => {
    page = newSkyrampPlaywrightPage(page);
    const name = uniqueName("Form item");

    await page.goto(`${uiUrl}/items`);
    const entries = page.getByTestId("items-list").getByTestId("item");
    await page.getByLabel("New item").fill(name);
    const responsePromise = page.waitForResponse(
      (res) => res.url().endsWith("/api/items") && res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Add item" }).click();
    const response = await responsePromise;
    checkRequestPayload(response.request().postDataJSON(), { name });
    expect(response.status()).toBe(201);

    await expect(page.getByLabel("New item")).toHaveValue("");
    await expect(page.getByTestId("item-error")).toBeHidden();
    // The API lists items by id, so the newest is last.
    await expect.poll(() => lastEntryText(entries)).toBe(name);

    await page.reload();
    await expect.poll(() => lastEntryText(entries)).toBe(name);
  });

  test("journey: sign in, add an item and see it listed on the Items page", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const username = process.env.SKYRAMP_UI_USERNAME;
    const password = process.env.SKYRAMP_UI_PASSWORD;
    if (!username || !password) {
      throw new Error("SKYRAMP_UI_USERNAME and SKYRAMP_UI_PASSWORD must be set to sign in");
    }
    const name = uniqueName("Journey item");
    const entries = page.getByTestId("items-list").getByTestId("item");

    await test.step("1. sign in on /login", async () => {
      await page.goto(`${uiUrl}/login`);
      await page.getByLabel("Email").fill(username);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/items$/);
      await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${username}`);
    });

    await test.step("2. the list shows one entry per item, each by its name in id order", async () => {
      const names = (await listItems(request)).map((item) => item.name);
      await expect.soft(entries).toHaveCount(names.length);
      await expect.soft(entries).toHaveText(names);
    });

    await test.step("3. add an item with the form", async () => {
      await page.getByLabel("New item").fill(name);
      const responsePromise = page.waitForResponse(
        (res) => res.url().endsWith("/api/items") && res.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Add item" }).click();
      const response = await responsePromise;
      checkRequestPayload(response.request().postDataJSON(), { name });
      await expect.soft(page.getByLabel("New item")).toHaveValue("");
      await expect.soft(page.getByTestId("item-error")).toBeHidden();
      await expect.soft.poll(() => lastEntryText(entries)).toBe(name);
    });

    await test.step("4. after a reload the new item is still listed last, by its name", async () => {
      await page.reload();
      await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${username}`);
      await expect(page.getByTestId("item-error")).toBeHidden();
      const names = (await listItems(request)).map((item) => item.name);
      expect(names[names.length - 1]).toBe(name);
      await expect.soft(entries).toHaveCount(names.length);
      await expect.soft(entries).toHaveText(names);
      await expect.poll(() => lastEntryText(entries)).toBe(name);
    });
  });
});
