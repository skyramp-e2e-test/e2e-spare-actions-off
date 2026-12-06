import type { APIRequestContext, Locator, Page, Response } from "@playwright/test";
import { newSkyrampPlaywrightPage } from "@skyramp/skyramp";

/** Where the app's pages are served. */
export const pagesUrl =
  process.env.SKYRAMP_TEST_SERVICE_URL_UI || process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";
/** Where the app's API is served. */
export const apiUrl = process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";

export type Item = { id: number; name: string; created_at: string };

/** A name no other run or test uses, so a test finds its own items by it. */
export function uniqueName(suffix: string): string {
  return `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${suffix}`;
}

function authHeaders(): Record<string, string> {
  const token = process.env.SKYRAMP_TEST_TOKEN;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Creates an item through POST /api/items and returns the stored row. */
export async function createItem(request: APIRequestContext, name: string): Promise<Item> {
  const res = await request.post(`${apiUrl}/api/items`, { data: { name }, headers: authHeaders() });
  if (res.status() !== 201) throw new Error(`POST /api/items answered ${res.status()}: ${await res.text()}`);
  return (await res.json()) as Item;
}

/** The /items page: its list of items and its add-item form. */
export class ItemsPage {
  readonly page: Page;
  readonly userStatus: Locator;
  readonly list: Locator;
  readonly entries: Locator;
  readonly newItemInput: Locator;
  readonly addButton: Locator;
  readonly error: Locator;

  constructor(page: Page) {
    // Wrap the Playwright page with the Skyramp page.
    this.page = newSkyrampPlaywrightPage(page);
    this.userStatus = this.page.getByTestId("user-status");
    this.list = this.page.getByTestId("items-list");
    this.entries = this.list.getByTestId("item");
    this.newItemInput = this.page.getByLabel("New item");
    this.addButton = this.page.getByRole("button", { name: "Add item" });
    this.error = this.page.getByTestId("item-error");
  }

  /** The list entries whose whole text is exactly `name`. */
  entryNamed(name: string): Locator {
    const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
    return this.entries.filter({ hasText: exact });
  }

  /** Waits for the page's own GET /api/items and returns the rows it rendered from. */
  waitForItemsLoad(): Promise<Response> {
    return this.page.waitForResponse(
      (r) => r.request().method() === "GET" && new URL(r.url()).pathname === "/api/items"
    );
  }

  /** Opens /items and returns the rows of the GET /api/items the page loaded. */
  async open(): Promise<Item[]> {
    const loaded = this.waitForItemsLoad();
    await this.page.goto(`${pagesUrl}/items`);
    return (await (await loaded).json()) as Item[];
  }

  /** Reloads /items and returns the rows of the GET /api/items the page loaded. */
  async reload(): Promise<Item[]> {
    const loaded = this.waitForItemsLoad();
    await this.page.reload();
    return (await (await loaded).json()) as Item[];
  }

  /** Types a name in New item and clicks Add item; returns the POST response and the rows the list reloads with. */
  async addItem(name: string): Promise<{ post: Response; items: Item[] }> {
    await this.newItemInput.fill(name);
    const posted = this.page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/items"
    );
    const reloaded = this.waitForItemsLoad();
    await this.addButton.click();
    const post = await posted;
    const items = (await (await reloaded).json()) as Item[];
    return { post, items };
  }
}
