// Page object for the Items page (/items) and the API it reads, shared by the Items tests.
import { expect, type APIRequestContext, type Locator, type Page, type Response } from "@playwright/test";

export type Item = { id: number; name: string; created_at: string };

export const appUrl = process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";

/** A name unique to this run, so a test finds the items it made among everyone else's. */
export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Creates an item through POST /api/items, as the plan's exact request, and returns it. */
export async function createItem(request: APIRequestContext, name: string): Promise<Item> {
  const res = await request.post(`${appUrl}/api/items`, { data: { name } });
  expect(res.status(), `POST /api/items ${JSON.stringify(name)}`).toBe(201);
  return (await res.json()) as Item;
}

export class ItemsPage {
  readonly entries: Locator;
  readonly list: Locator;
  readonly newItemInput: Locator;
  readonly addButton: Locator;
  readonly error: Locator;
  readonly userStatus: Locator;

  constructor(readonly page: Page) {
    this.entries = page.getByTestId("item");
    this.list = page.getByTestId("items-list");
    this.newItemInput = page.getByLabel("New item");
    this.addButton = page.getByRole("button", { name: "Add item" });
    this.error = page.getByTestId("item-error");
    this.userStatus = page.getByTestId("user-status");
  }

  /** The list entry that shows exactly this item name (names are unique to the run). */
  entry(name: string): Locator {
    return this.list.getByTestId("item").filter({ hasText: name });
  }

  /** Waits for the next GET /api/items the page sends and returns the items it rendered from. */
  nextItemsLoad(): Promise<Response> {
    return this.page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/items" && r.request().method() === "GET",
    );
  }

  /** Opens /items and returns the items its own GET /api/items answered with. */
  async open(): Promise<Item[]> {
    const load = this.nextItemsLoad();
    await this.page.goto(`${appUrl}/items`);
    return (await (await load).json()) as Item[];
  }

  /** Fills "New item", clicks "Add item", and returns the POST response. */
  async add(name: string): Promise<Response> {
    const post = this.page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/items" && r.request().method() === "POST",
    );
    await this.newItemInput.fill(name);
    await this.addButton.click();
    return post;
  }
}
