// Contract tests for the slow items report, GET /api/items/slow.
// Started from a Skyramp v1.3.56 contract draft (skyramp generate contract rest .../api/items/slow --method GET).
//
// The report answers only after 6 minutes, so the requests are made once in beforeAll and each test checks one
// clause of what came back. The app has no route to delete items: each run leaves its two items, named
// slow-report-<uuid> and slow-count-<uuid>, behind.

import { randomUUID } from "crypto";
import assert from "assert";
import { test } from "@playwright/test";
import { SkyrampClient, checkSchema, getBaseUrl, getResponseValue } from "@skyramp/skyramp";

// URL for test requests
const URL = getBaseUrl("SKYRAMP_TEST_SERVICE_URL_APP", "http://localhost:3000");

const SIX_MINUTES_MS = 6 * 60 * 1000;
const EIGHT_MINUTES_MS = 8 * 60 * 1000;

function authHeaders(): Record<string, string> {
  // Definition of authentication header
  const headers: Record<string, string> = {};
  if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
    headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
  }
  return headers;
}

function header(response: { responseHeaders?: Record<string, string> }, name: string): string | undefined {
  const headers = response.responseHeaders || {};
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : String(headers[key]);
}

async function listItems(client: SkyrampClient): Promise<Array<{ id: number; name: string }>> {
  const response = await client.sendRequest({ url: URL, path: "/api/items", method: "GET", headers: authHeaders() });
  assert.strictEqual(response.statusCode, 200, "GET /api/items status code");
  return JSON.parse(response.responseBody);
}

async function createItem(client: SkyrampClient, name: string): Promise<{ id: number; name: string }> {
  const response = await client.sendRequest({
    url: URL,
    path: "/api/items",
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  assert.strictEqual(response.statusCode, 201, "POST /api/items status code");
  return JSON.parse(response.responseBody);
}

test.describe("slow items report", () => {
  let itemsBefore: number;
  let slowGetResponse: any;
  let elapsedMs: number;
  let itemsAfter: Array<{ id: number; name: string }>;
  let created: Array<{ id: number; name: string }>;

  test.beforeAll(async () => {
    test.setTimeout(EIGHT_MINUTES_MS + 60 * 1000);
    // Invocation of Skyramp Client
    const client = new SkyrampClient();

    // At least one item exists before the count is read.
    created = [await createItem(client, `slow-report-${randomUUID()}`)];
    itemsBefore = (await listItems(client)).length;
    created.push(await createItem(client, `slow-count-${randomUUID()}`));

    // Execute Request
    const started = Date.now();
    slowGetResponse = await client.sendRequest({
      url: URL,
      path: "/api/items/slow",
      method: "GET",
      headers: authHeaders(),
    });
    elapsedMs = Date.now() - started;

    itemsAfter = await listItems(client);
  });

  test("answers 200 with a JSON count equal to the number of items", async () => {
    // Expected Response Body
    const expectedSlowGetResponseBody = `{
        "count": 4
    }`;

    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    assert.match(header(slowGetResponse, "content-type") || "", /^application\/json/, "content type");
    assert.ok(checkSchema(slowGetResponse, expectedSlowGetResponseBody), "schema should match");
    const count = getResponseValue(slowGetResponse, "count");
    assert.strictEqual(typeof count, "number", "count is a number");
    assert.ok(Number.isInteger(count), "count is an integer");
    assert.deepStrictEqual(Object.keys(JSON.parse(slowGetResponse.responseBody)), ["count"], "body holds only count");
    assert.strictEqual(count, itemsAfter.length, "count equals the length of GET /api/items");
    // The items this test made are among those counted.
    const names = itemsAfter.map((item) => item.name);
    for (const item of created) assert.ok(names.includes(item.name), `${item.name} is listed`);
  });

  test("answers only after six minutes", async () => {
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    assert.ok(elapsedMs >= SIX_MINUTES_MS - 1000, `answered after ${elapsedMs} ms, expected at least ${SIX_MINUTES_MS} ms`);
    assert.ok(elapsedMs < EIGHT_MINUTES_MS, `answered after ${elapsedMs} ms, expected under ${EIGHT_MINUTES_MS} ms`);
  });

  test("counts the items added before the request", async () => {
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    // One item was added after itemsBefore was read, and none removed (the app cannot delete items).
    assert.strictEqual(getResponseValue(slowGetResponse, "count"), itemsBefore + 1, "count");
  });
});
