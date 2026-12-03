// Contract test for the slow items report, GET /api/items/slow.
// Started from a Skyramp contract draft (skyramp generate contract rest .../api/items/slow --method GET).
import { randomUUID } from "crypto";
import { expect } from "@playwright/test";
const { test, SkyrampClient, checkSchema, getBaseUrl } = require("@skyramp/skyramp");

// URL for test requests
const URL = getBaseUrl("SKYRAMP_TEST_SERVICE_URL_APP", "http://localhost:3000");

// The report answers after 6 minutes; the client waits up to 7 (420s) for it.
const REPORT_DELAY_MS = 6 * 60 * 1000;
const CLIENT_TIMEOUT_MS = 420 * 1000;

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
    headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
  }
  return headers;
}

function headerValue(headers: Record<string, unknown>, name: string): string {
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name);
  const value = key === undefined ? "" : headers[key];
  return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}

// contract test for /api/items/slow GET
test("slow items report answers after six minutes with the number of stored items", async () => {
  test.setTimeout(CLIENT_TIMEOUT_MS + 60 * 1000);
  // Invocation of Skyramp Client
  const client = new SkyrampClient();
  const headers = authHeaders();

  // Seed: an item of this run, so the report has at least one row to count.
  const itemName = `slow-report-${randomUUID()}`;
  const createResponse = await client.sendRequest({
    url: URL,
    path: "/api/items",
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ name: itemName }),
  });
  expect(createResponse.statusCode, "create item status").toBe(201);

  const before = await client.sendRequest({ url: URL, path: "/api/items", method: "GET", headers });
  expect(before.statusCode).toBe(200);
  const lengthBefore = JSON.parse(before.responseBody).length;

  // Expected Response Body
  const expectedSlowGetResponseBody = `{
        "count": 2
    }`;

  // Execute Request
  const started = Date.now();
  const slowGetResponse = await client.sendRequest({
    url: URL,
    path: "/api/items/slow",
    method: "GET",
    headers: headers,
  });
  const elapsedMs = Date.now() - started;

  const after = await client.sendRequest({ url: URL, path: "/api/items", method: "GET", headers });
  expect(after.statusCode).toBe(200);
  const itemsAfter: Array<{ name: string }> = JSON.parse(after.responseBody);

  // R1b: answered (not timed out or dropped), and no sooner than the 6-minute delay.
  expect.soft(slowGetResponse.error || "", "request error").toBe("");
  expect.soft(elapsedMs, "elapsed ms before the report answered").toBeGreaterThanOrEqual(REPORT_DELAY_MS);

  // R1a: 200 application/json {"count": <integer>} equal to the number of items GET /api/items lists.
  expect(slowGetResponse.statusCode, "status code").toBe(200);
  expect.soft(headerValue(slowGetResponse.responseHeaders, "content-type")).toContain("application/json");
  expect.soft(checkSchema(slowGetResponse, expectedSlowGetResponseBody), "schema should match").toBeTruthy();
  const body = JSON.parse(slowGetResponse.responseBody);
  expect.soft(Object.keys(body)).toEqual(["count"]);
  expect.soft(typeof body.count, "count is a number, not a string").toBe("number");
  expect.soft(Number.isInteger(body.count), "count is an integer").toBe(true);
  expect.soft(itemsAfter.map((i) => i.name)).toContain(itemName);
  expect.soft(body.count, "count >= number of items before the call").toBeGreaterThanOrEqual(lengthBefore);
  expect.soft(body.count, "count equals the number of items listed after the answer").toBe(itemsAfter.length);
  expect.soft(body.count).toBeGreaterThanOrEqual(1);
});
