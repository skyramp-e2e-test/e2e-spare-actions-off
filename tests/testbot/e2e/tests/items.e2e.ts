// The Items page (/items) lists every item from GET /api/items by name, and its add form.
import { test, expect } from "@playwright/test";
import { checkRequestPayload, newSkyrampPlaywrightPage } from "@skyramp/skyramp";
import { ItemsPage, createItem, uniqueName, type Item } from "../support/items-page";

const names = (items: Item[]) => items.map((i) => i.name);

test.describe("Items page", () => {
  test.beforeEach(async ({ page }) => {
    page.setDefaultTimeout(15000);
  });

  test("lists every item by name, in the API's order", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const nameA = uniqueName("Plan item A");
    const nameB = uniqueName("Plan item B");
    const a = await createItem(request, nameA);
    const b = await createItem(request, nameB);

    const items = new ItemsPage(page);
    const loaded = await items.open();
    // One entry per item the page's own GET /api/items returned, each showing that item's name, in id order.
    await expect(items.entries).toHaveText(names(loaded), { useInnerText: true });
    await expect(items.entries).toHaveCount(loaded.length);
    // The two items this test created are shown by name, A before B.
    const ia = loaded.findIndex((i) => i.id === a.id);
    const ib = loaded.findIndex((i) => i.id === b.id);
    expect(ia).toBeGreaterThanOrEqual(0);
    expect(ib).toBeGreaterThan(ia);
    await expect(items.entry(nameA)).toHaveText(nameA);
    await expect(items.entry(nameB)).toHaveText(nameB);
    await expect(items.entries.filter({ hasText: /^undefined$/ })).toHaveCount(0);
  });

  test("no entry is blank: each shows the API's name at its index", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const name = uniqueName("Blank check");
    const created = await createItem(request, name);

    const items = new ItemsPage(page);
    const loaded = await items.open();
    const idx = loaded.findIndex((i) => i.id === created.id);
    expect(idx).toBeGreaterThanOrEqual(0);
    await expect(items.entries).toHaveCount(loaded.length);
    await expect(items.entries.filter({ hasText: /\S/ })).toHaveCount(loaded.length);
    await expect(items.entry(name)).toHaveText(name);
  });

  test("adding an item through the form shows it by name as the last entry", async ({ page }) => {
    page = newSkyrampPlaywrightPage(page);
    const items = new ItemsPage(page);
    const before = await items.open();
    await expect(items.entries).toHaveCount(before.length);

    const name = uniqueName("Walk item");
    const reload = items.nextItemsLoad();
    const post = await items.add(name);
    checkRequestPayload(post.request().postDataJSON(), { name });
    expect(post.status()).toBe(201);
    const created = (await post.json()) as Item;
    const after = (await (await reload).json()) as Item[];

    await expect(items.newItemInput).toHaveValue("");
    await expect(items.error).toBeHidden();
    // The new item is the last item the page reloaded, and the last entry shows its name.
    expect(after[after.length - 1].id).toBe(created.id);
    await expect(items.entries).toHaveCount(after.length);
    await expect(items.entry(name)).toHaveText(name);
    // Every earlier item still shows its name.
    await expect(items.entries).toHaveText(names(after), { useInnerText: true });
    expect(after.slice(0, before.length).map((i) => i.id)).toEqual(before.map((i) => i.id));

    // It holds after a reload.
    const reloaded = await items.open();
    const idx = reloaded.findIndex((i) => i.id === created.id);
    expect(idx).toBeGreaterThanOrEqual(0);
    await expect(items.entry(name)).toHaveText(name);
  });

  test("an item name with markup is shown as literal text", async ({ page, request }) => {
    page = newSkyrampPlaywrightPage(page);
    const name = uniqueName("<b>bold</b> & co");
    const created = await createItem(request, name);

    const items = new ItemsPage(page);
    const loaded = await items.open();
    const idx = loaded.findIndex((i) => i.id === created.id);
    expect(idx).toBeGreaterThanOrEqual(0);
    await expect(items.entries).toHaveCount(loaded.length);
    await expect(items.entry(name)).toHaveJSProperty("textContent", name);
    await expect(items.list.getByText("bold", { exact: true })).toHaveCount(0);
  });

  test("a whitespace-only name shows 'name is required' and adds no entry", async ({ page }) => {
    page = newSkyrampPlaywrightPage(page);
    const items = new ItemsPage(page);
    const loaded = await items.open();
    await expect(items.entries).toHaveCount(loaded.length);

    const post = await items.add("   ");
    checkRequestPayload(post.request().postDataJSON(), { name: "   " });
    expect(post.status()).toBe(400);
    await expect(items.error).toBeVisible();
    await expect(items.error).toHaveText("name is required");
    await expect(items.entries).toHaveCount(loaded.length);
  });
});
