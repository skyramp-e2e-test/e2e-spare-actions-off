import { test, expect, checkRequestPayload } from "@skyramp/skyramp";
import { ItemsPage, createItem, uniqueName } from "../pages/items-page";

test.describe("Items page lists each item by name", () => {
  test.setTimeout(60000);

  test("lists every stored item as its own entry showing its name, in API order", async ({ page }) => {
    const items = new ItemsPage(page);
    const alpha = await createItem(page.request, uniqueName("alpha"));
    const beta = await createItem(page.request, uniqueName("beta"));

    const rows = await test.step("open /items", () => items.open());

    await test.step("the page's GET /api/items holds both seeded items, in id order", async () => {
      const alphaAt = rows.findIndex((r) => r.id === alpha.id);
      const betaAt = rows.findIndex((r) => r.id === beta.id);
      expect(alphaAt).toBeGreaterThanOrEqual(0);
      expect(betaAt).toBeGreaterThan(alphaAt);
      expect(rows.map((r) => r.id)).toEqual([...rows.map((r) => r.id)].sort((a, b) => a - b));
    });

    await test.step("one entry per item, each reading exactly that item's name", async () => {
      await expect(items.list).toBeVisible();
      await expect(items.entries).toHaveText(rows.map((r) => r.name));
    });

    await test.step("the seeded entries read their names", async () => {
      await expect(items.entries.nth(rows.findIndex((r) => r.id === alpha.id))).toHaveText(alpha.name);
      await expect(items.entries.nth(rows.findIndex((r) => r.id === beta.id))).toHaveText(beta.name);
    });
  });

  test("an item added through the form appears with its name without a reload", async ({ page }) => {
    const items = new ItemsPage(page);
    const name = uniqueName("gamma");
    await items.open();

    const { post, items: rows } = await test.step("add the item through the form", () => items.addItem(`  ${name}  `));

    await test.step("the form posts the entered name", async () => {
      checkRequestPayload(post.request().postDataJSON(), { name: `  ${name}  ` });
      expect(post.status()).toBe(201);
    });

    const created = (await post.json()) as { id: number; name: string };
    const at = rows.findIndex((r) => r.id === created.id);

    await test.step("the new entry reads the trimmed name, after every earlier item", async () => {
      expect(at).toBeGreaterThanOrEqual(0);
      expect(rows.slice(0, at).every((r) => r.id < created.id)).toBe(true);
      await expect(items.entries).toHaveText(rows.map((r) => r.name));
      await expect(items.entries.nth(at)).toHaveText(name);
    });

    await test.step("the input is cleared and no error is shown", async () => {
      await expect(items.newItemInput).toHaveValue("");
      await expect(items.error).toBeHidden();
    });
  });

  test("an item added through the form is still listed by name after a reload", async ({ page }) => {
    const items = new ItemsPage(page);
    const name = uniqueName("gamma");
    await items.open();

    const { post } = await test.step("add the item through the form", () => items.addItem(name));
    expect(post.status()).toBe(201);
    const created = (await post.json()) as { id: number };

    const rows = await test.step("reload /items", () => items.reload());

    await test.step("every item is listed by name in id order, the added one included", async () => {
      const at = rows.findIndex((r) => r.id === created.id);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(rows.map((r) => r.id)).toEqual([...rows.map((r) => r.id)].sort((a, b) => a - b));
      await expect(items.entries).toHaveText(rows.map((r) => r.name));
      await expect(items.entries.nth(at)).toHaveText(name);
    });
  });

  test("no item entry is blank or reads undefined", async ({ page }) => {
    const items = new ItemsPage(page);
    const delta = await createItem(page.request, uniqueName("delta"));

    const rows = await test.step("open /items", () => items.open());
    await expect(items.entries).toHaveCount(rows.length);

    await test.step("the seeded item's entry reads its name", async () => {
      const at = rows.findIndex((r) => r.id === delta.id);
      expect(at).toBeGreaterThanOrEqual(0);
      await expect(items.entries.nth(at)).toHaveText(delta.name);
    });

    await test.step("no entry is empty or reads undefined", async () => {
      const texts = await items.entries.allTextContents();
      expect(texts.filter((t) => t.trim() === "" || t.trim() === "undefined")).toEqual([]);
    });
  });
});
