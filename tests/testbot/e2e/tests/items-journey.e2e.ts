// Journey: sign in, see my items listed, and add a new one.
import { test, expect, newSkyrampPlaywrightPage, checkRequestPayload } from "@skyramp/skyramp";
import { baseUrl, createItem, expectEntriesMatchApi, itemEntries, listItems, readEntries, uniqueSuffix } from "../support/items";

test("sign in, see my items listed by name, and add a new one", async ({ page, request }) => {
  test.setTimeout(90_000);
  page = newSkyrampPlaywrightPage(page);
  const email = process.env.SKYRAMP_UI_USERNAME;
  const password = process.env.SKYRAMP_UI_PASSWORD;
  if (!email || !password) throw new Error("SKYRAMP_UI_USERNAME and SKYRAMP_UI_PASSWORD must be set to sign in");
  const u = uniqueSuffix();
  await createItem(request, `Alpha ${u}`);
  await createItem(request, `Beta ${u}`);

  await test.step("1. sign in on /login", async () => {
    await page.goto(`${baseUrl}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/items$/);
    await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${email}`);
  });

  await test.step("2. see each item listed by its name, in API order", async () => {
    const before = await listItems(request);
    const shown = await readEntries(page, before.length);
    const after = await listItems(request);
    expect.soft(shown).toEqual(after.slice(0, shown.length).map((i) => i.name));
    expect.soft(shown.filter((t) => t.trim() === "")).toEqual([]);
    const alpha = shown.indexOf(`Alpha ${u}`);
    expect.soft(alpha).toBeGreaterThanOrEqual(0);
    expect.soft(shown[alpha + 1]).toBe(`Beta ${u}`);
  });

  let created: { id: number; name: string } | undefined;
  await test.step("3. add a new item through the form", async () => {
    const input = page.getByLabel("New item");
    await input.fill(`  New ${u}  `);
    const postPromise = page.waitForResponse((r) => r.url().endsWith("/api/items") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Add item" }).click();
    const post = await postPromise;
    checkRequestPayload(post.request().postDataJSON(), { name: `  New ${u}  ` });
    expect(post.status()).toBe(201);
    created = await post.json();
    await expect(input).toHaveValue("");
    await expect(page.getByTestId("item-error")).toBeHidden();
    await expect.soft(itemEntries(page).filter({ hasText: `New ${u}` })).toHaveText([`New ${u}`]);
  });

  await test.step("4. reload and see the same list ending with the new item", async () => {
    await page.reload();
    const after = await listItems(request);
    const shown = await expectEntriesMatchApi(page, request, after);
    expect(created?.name).toBe(`New ${u}`);
    expect(shown.indexOf(`New ${u}`)).toBe(after.findIndex((i) => i.id === created?.id));
    expect(shown.indexOf(`Alpha ${u}`) + 1).toBe(shown.indexOf(`Beta ${u}`));
    expect(shown.filter((t) => t.trim() === "")).toEqual([]);
    await expect(page.getByTestId("user-status")).toHaveText(`Signed in as ${email}`);
    await expect(page.getByLabel("New item")).toHaveValue("");
    await expect(page.getByTestId("item-error")).toBeHidden();
  });
});
