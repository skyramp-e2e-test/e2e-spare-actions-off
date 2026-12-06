// Shared helpers for the Items page tests: run-unique names, seeding items through the API,
// signing in through the login page, and reading the list the way the page shows it.
import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@skyramp/skyramp";

export const baseUrl = process.env.SKYRAMP_TEST_BASE_URL || process.env.SKYRAMP_TEST_SERVICE_URL_APP || "http://localhost:3000";

export type ApiItem = { id: number; name: string; created_at: string };

/** A suffix unique to this run; every item name these tests create contains "tbitems-" so cleanup can find it. */
export const uniqueSuffix = (): string => `tbitems-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

const authHeaders = (): Record<string, string> =>
  process.env.SKYRAMP_TEST_TOKEN ? { Authorization: `Bearer ${process.env.SKYRAMP_TEST_TOKEN}` } : {};

export async function createItem(request: APIRequestContext, name: string): Promise<ApiItem> {
  const res = await request.post(`${baseUrl}/api/items`, { data: { name }, headers: authHeaders() });
  expect(res.status()).toBe(201);
  const item = (await res.json()) as ApiItem;
  expect(item.name).toBe(name.trim());
  return item;
}

export async function listItems(request: APIRequestContext): Promise<ApiItem[]> {
  const res = await request.get(`${baseUrl}/api/items`, { headers: authHeaders() });
  expect(res.status()).toBe(200);
  return (await res.json()) as ApiItem[];
}

export async function signIn(page: Page): Promise<void> {
  const email = process.env.SKYRAMP_UI_USERNAME;
  const password = process.env.SKYRAMP_UI_PASSWORD;
  if (!email || !password) throw new Error("SKYRAMP_UI_USERNAME and SKYRAMP_UI_PASSWORD must be set to sign in");
  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${email}`);
}

export const itemsList = (page: Page) => page.getByTestId("items-list");
export const itemEntries = (page: Page) => itemsList(page).getByTestId("item");

/** Waits until the list has rendered at least `min` entries, then returns every entry's text. */
export async function readEntries(page: Page, min: number): Promise<string[]> {
  await expect.poll(() => itemEntries(page).count()).toBeGreaterThanOrEqual(min);
  return itemEntries(page).allTextContents();
}

/**
 * The page shows the API's rows in id order. Other tests may add items while this one runs, and those only ever
 * append (rows are ordered by id), so the page's entries must equal the first entries of a later GET /api/items,
 * and be at least as many as an earlier one returned.
 */
export async function expectEntriesMatchApi(page: Page, request: APIRequestContext, before: ApiItem[]): Promise<string[]> {
  const shown = await readEntries(page, before.length);
  const after = await listItems(request);
  expect(shown.length).toBeGreaterThanOrEqual(before.length);
  expect(shown).toEqual(after.slice(0, shown.length).map((i) => i.name));
  return shown;
}
