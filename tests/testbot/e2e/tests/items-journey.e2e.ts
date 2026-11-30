// Journey: sign in, see every item by name on /items, add one, and find it there after a reload.
import { test, expect } from "@playwright/test";
import { checkRequestPayload, newSkyrampPlaywrightPage } from "@skyramp/skyramp";
import { ItemsPage, appUrl, createItem, uniqueName, type Item } from "../support/items-page";

const username = process.env.SKYRAMP_UI_USERNAME ?? "";
const password = process.env.SKYRAMP_UI_PASSWORD ?? "";

test("signs in and adds an item, seeing every item by name", async ({ page, request }) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(15000);
  page = newSkyrampPlaywrightPage(page);
  expect(username, "SKYRAMP_UI_USERNAME must be set").not.toBe("");
  expect(password, "SKYRAMP_UI_PASSWORD must be set").not.toBe("");

  const seedName = uniqueName("Journey seed");
  const seed = await createItem(request, seedName);
  const newName = uniqueName("Journey item");
  const items = new ItemsPage(page);
  let shown: Item[] = [];
  let created: Item | undefined;
  let countAfterAdd = 0;

  await test.step("1. sign in on /login", async () => {
    await page.goto(`${appUrl}/login`);
    await page.getByLabel("Email").fill(username);
    await page.getByLabel("Password").fill(password);
    const load = items.nextItemsLoad();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`${appUrl}/items`);
    shown = (await (await load).json()) as Item[];
    await expect.soft(items.userStatus).toHaveText(`Signed in as ${username}`);
  });

  await test.step("2. view the item list: each entry shows its name", async () => {
    await expect.soft(items.entries).toHaveCount(shown.length);
    await expect.soft(items.entries).toHaveText(shown.map((i) => i.name), { useInnerText: true });
    const idx = shown.findIndex((i) => i.id === seed.id);
    expect.soft(idx, "seeded item is in the list the page loaded").toBeGreaterThanOrEqual(0);
    await expect.soft(items.entry(seedName)).toHaveText(seedName);
  });

  await test.step("3. add an item through the form", async () => {
    const reload = items.nextItemsLoad();
    const post = await items.add(newName);
    checkRequestPayload(post.request().postDataJSON(), { name: newName });
    expect(post.status()).toBe(201);
    created = (await post.json()) as Item;
    const after = (await (await reload).json()) as Item[];
    countAfterAdd = after.length;
    await expect.soft(items.newItemInput).toHaveValue("");
    await expect.soft(items.error).toBeHidden();
    await expect.soft(items.entries).toHaveCount(after.length);
    expect.soft(after.length).toBeGreaterThanOrEqual(shown.length + 1);
    expect.soft(after[after.length - 1].id).toBe(created.id);
    await expect.soft(items.entry(newName)).toHaveText(newName);
  });

  await test.step("4. reload /items: the list still shows every item by name", async () => {
    const reloaded = await items.open();
    await expect.soft(items.error).toBeHidden();
    await expect.soft(items.userStatus).toHaveText(`Signed in as ${username}`);
    await expect.soft(items.entries).toHaveCount(reloaded.length);
    expect.soft(reloaded.length).toBeGreaterThanOrEqual(countAfterAdd);
    await expect.soft(items.entries).toHaveText(reloaded.map((i) => i.name), { useInnerText: true });
    const seedIdx = reloaded.findIndex((i) => i.id === seed.id);
    const newIdx = reloaded.findIndex((i) => i.id === created?.id);
    expect.soft(newIdx).toBeGreaterThan(seedIdx);
    await expect.soft(items.entry(seedName)).toHaveText(seedName);
    await expect.soft(items.entry(newName)).toHaveText(newName);
  });
});
