// Started from a Skyramp v1.3.56 contract test draft for GET /api/items/slow (javascript, playwright).
//
// GET /api/items/slow answers only after a 6-minute wait, so the checks below share one slow
// request, made in beforeAll after an item is created, to keep the file near 6-7 minutes.
// The Skyramp client has no 5-minute header timeout (Node's built-in fetch gives up at 300 s).

// Import of required libraries
import { test, SkyrampClient } from "@skyramp/skyramp";
import assert from "assert";

// URL for test requests
const URL = process.env.SKYRAMP_TEST_SERVICE_URL_APP || process.env.SKYRAMP_TEST_BASE_URL || "http://localhost:3000";

const SIX_MINUTES_MS = 6 * 60 * 1000;
// The slow answer may arrive later than 6 minutes; give it up to 8.
const SLOW_CLIENT_TIMEOUT_MS = 480000;

type Item = { id: number; name: string; created_at: string };

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
    headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
  }
  return headers;
}

function headerValue(headers: Record<string, string> | undefined, name: string): string | undefined {
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : headers![key];
}

async function listItems(client: any): Promise<Item[]> {
  const response = await client.sendRequest({ url: URL, path: "/api/items", method: "GET", headers: authHeaders() });
  assert.strictEqual(response.statusCode, 200, "GET /api/items status code");
  return JSON.parse(response.responseBody) as Item[];
}

test.describe("slow items report", () => {
  test.describe.configure({ mode: "serial" });

  const createdName = `slow-report-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let itemsBefore: Item[] = [];
  let created: Item;
  let slowGetResponse: any;
  let elapsedMs = 0;
  let itemsAfter: Item[] = [];

  test.beforeAll(async () => {
    test.setTimeout(SLOW_CLIENT_TIMEOUT_MS + 60000);
    // Invocation of Skyramp Client
    const client = new SkyrampClient();

    itemsBefore = await listItems(client);

    const createResponse = await client.sendRequest({
      url: URL,
      path: "/api/items",
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: createdName }),
    });
    assert.strictEqual(createResponse.statusCode, 201, "POST /api/items status code");
    created = JSON.parse(createResponse.responseBody) as Item;
    assert.strictEqual(created.name, createdName, "created item name");

    // Execute Request
    const start = performance.now();
    slowGetResponse = await client.sendRequest({
      url: URL,
      path: "/api/items/slow",
      method: "GET",
      headers: authHeaders(),
    });
    elapsedMs = performance.now() - start;

    // Read the items table right after the answer arrives, with no writes in between.
    itemsAfter = await listItems(client);
  });

  test("answers 200 with a JSON object holding only an integer count of the items", async () => {
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    const contentType = headerValue(slowGetResponse.responseHeaders, "Content-Type") || "";
    assert.match(contentType, /^application\/json/, "Content-Type");
    const body = JSON.parse(slowGetResponse.responseBody);
    assert.ok(body !== null && typeof body === "object" && !Array.isArray(body), "body is a JSON object");
    assert.deepStrictEqual(Object.keys(body), ["count"], "body has the single key count");
    assert.strictEqual(typeof body.count, "number", "count is a JSON number");
    assert.ok(Number.isInteger(body.count), "count is an integer");
    assert.strictEqual(body.count, itemsAfter.length, "count equals the number of items GET /api/items returns");
  });

  test("answers no sooner than 6 minutes after the request", async () => {
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    assert.ok(elapsedMs >= SIX_MINUTES_MS, `answered after ${Math.round(elapsedMs)} ms, expected at least ${SIX_MINUTES_MS} ms`);
  });

  test("counts an item created before the report was requested", async () => {
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    const body = JSON.parse(slowGetResponse.responseBody);
    assert.ok(itemsAfter.some((item) => item.id === created.id && item.name === createdName), "created item is listed");
    assert.strictEqual(body.count, itemsAfter.length, "count equals the items listed right after the answer");
    assert.ok(body.count >= itemsBefore.length + 1, `count ${body.count} includes the created item (before: ${itemsBefore.length})`);
  });
});
