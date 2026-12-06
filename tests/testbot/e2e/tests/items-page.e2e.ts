// The Items page lists every stored item (GET /api/items) as its own entry showing the item's name.
import { test, expect, newSkyrampPlaywrightPage, checkRequestPayload } from "@skyramp/skyramp";
import { createItem, expectEntriesMatchApi, itemEntries, listItems, readEntries, signIn, uniqueSuffix } from "../support/items";

test.describe.configure({ timeout: 60_000 });

test("each stored item is shown on the Items page by its exact name, no entry blank", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const u = uniqueSuffix();
  const alpha = await createItem(request, `Alpha ${u}`);
  const beta = await createItem(request, `Beta ${u}`);
  const before = await listItems(request);

  await page.goto("/items");
  await readEntries(page, before.length);

  await expect(itemEntries(page).filter({ hasText: alpha.name })).toHaveText([`Alpha ${u}`]);
  await expect(itemEntries(page).filter({ hasText: beta.name })).toHaveText([`Beta ${u}`]);
  const texts = await itemEntries(page).allTextContents();
  expect(texts.filter((t) => t.trim() === "")).toEqual([]);
  for (const row of before) expect(texts).toContain(row.name);
});

test("the Items page has one entry per item in the API's id order", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const u = uniqueSuffix();
  await createItem(request, `First ${u}`);
  await createItem(request, `Second ${u}`);
  const before = await listItems(request);

  await page.goto("/items");
  const shown = await expectEntriesMatchApi(page, request, before);
  const first = shown.indexOf(`First ${u}`);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(shown[first + 1]).toBe(`Second ${u}`);
});

test("an item added through the form is shown by its trimmed name at once and after reload", async ({ page, request }) => {
  page = newSkyrampPlaywrightPage(page);
  const u = uniqueSuffix();
  // An earlier item, so the test can check existing entries keep their names after the add.
  const earlier = await createItem(request, `Earlier ${u}`);
  await signIn(page);
  const before = await listItems(request);
  await readEntries(page, before.length);

  await test.step("add an item through the form", async () => {
    const input = page.getByLabel("New item");
    await expect(input).toBeVisible();
    await input.fill(`  New ${u}  `);
    const postPromise = page.waitForResponse((r) => r.url().endsWith("/api/items") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Add item" }).click();
    const post = await postPromise;
    checkRequestPayload(post.request().postDataJSON(), { name: `  New ${u}  ` });
    expect(post.status()).toBe(201);

    await expect(input).toHaveValue("");
    await expect(page.getByTestId("item-error")).toBeHidden();
    await expect.soft(itemEntries(page).filter({ hasText: `New ${u}` })).toHaveText([`New ${u}`]);
    await expect.soft(itemEntries(page).filter({ hasText: earlier.name })).toHaveText([`Earlier ${u}`]);
    const shown = await itemEntries(page).allTextContents();
    const now = await listItems(request);
    expect.soft(shown).toEqual(now.slice(0, shown.length).map((i) => i.name));
  });

  await test.step("reload the page", async () => {
    await page.reload();
    const after = await listItems(request);
    const shown = await expectEntriesMatchApi(page, request, after);
    expect(shown.indexOf(`New ${u}`)).toBe(after.findIndex((i) => i.name === `New ${u}`));
    await expect(itemEntries(page).filter({ hasText: `New ${u}` })).toHaveText([`New ${u}`]);
  });
});
