import { test, expect } from "@skyramp/skyramp";
import { ItemsPage, pagesUrl, uniqueName } from "../pages/items-page";

test("signed-in user adds an item and sees every item listed by name on the Items page", async ({ page }) => {
  test.setTimeout(90000);
  const username = process.env.SKYRAMP_UI_USERNAME as string;
  const password = process.env.SKYRAMP_UI_PASSWORD as string;
  const items = new ItemsPage(page);
  const name = uniqueName("gamma");
  let rows: { id: number; name: string }[] = [];

  await test.step("1. sign in and land on /items", async () => {
    const loaded = items.waitForItemsLoad();
    await items.page.goto(`${pagesUrl}/login`);
    await items.page.getByLabel("Email").fill(username);
    await items.page.getByLabel("Password").fill(password);
    await items.page.getByRole("button", { name: "Sign in" }).click();
    await items.page.waitForURL("**/items");
    rows = await (await loaded).json();
    await expect(items.userStatus).toHaveText(`Signed in as ${username}`);
  });

  await test.step("2. the list shows one entry per item, each with its name, in API order", async () => {
    expect.soft(rows.map((r) => r.id)).toEqual([...rows.map((r) => r.id)].sort((a, b) => a - b));
    await expect.soft(items.entries).toHaveText(rows.map((r) => r.name));
  });

  let createdId = -1;
  await test.step("3. add an item through the form", async () => {
    const added = await items.addItem(name);
    expect(added.post.status()).toBe(201);
    createdId = ((await added.post.json()) as { id: number }).id;
    rows = added.items;
    const at = rows.findIndex((r) => r.id === createdId);
    expect.soft(at).toBeGreaterThanOrEqual(0);
    await expect.soft(items.entryNamed(name)).toHaveCount(1);
    await expect.soft(items.newItemInput).toHaveValue("");
    await expect.soft(items.error).toBeHidden();
  });

  await test.step("4. reload: the added item and every earlier one are still listed by name", async () => {
    rows = await items.reload();
    const at = rows.findIndex((r) => r.id === createdId);
    expect.soft(at).toBeGreaterThanOrEqual(0);
    expect.soft(rows.slice(0, at).every((r) => r.id < createdId)).toBe(true);
    await expect(items.userStatus).toHaveText(`Signed in as ${username}`);
    await expect.soft(items.entries).toHaveText(rows.map((r) => r.name));
    await expect.soft(items.entryNamed(name)).toHaveCount(1);
    await expect(items.newItemInput).toHaveValue("");
    await expect(items.error).toBeHidden();
  });
});
