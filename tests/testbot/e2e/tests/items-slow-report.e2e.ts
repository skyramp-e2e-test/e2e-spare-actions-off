// Started from a Skyramp v1.3.56 integration draft (POST /api/items, GET /api/items/slow, GET /api/items).
import { test, SkyrampClient, getBaseUrl, uniqueSuffix } from "@skyramp/skyramp";
import assert from "assert";

// URL for test requests
const URL_localhost = getBaseUrl("SKYRAMP_TEST_SERVICE_URL_APP", "http://localhost:3000");

const SLOW_WAIT_MS = 360_000;
const SLOW_LIMIT_MS = 420_000;

// Rejects when the request has not been answered within `ms`.
function within<T>(ms: number, label: string, request: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} not answered within ${ms} ms`)), ms);
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

function contentType(response: { responseHeaders?: Record<string, unknown> }): string {
  const headers = response.responseHeaders || {};
  const key = Object.keys(headers).find((name) => name.toLowerCase() === "content-type");
  const value = key ? headers[key] : "";
  return String(Array.isArray(value) ? value[0] : value);
}

test("slow items report answers after six minutes with the item count, without blocking other requests", async () => {
  test.setTimeout(SLOW_LIMIT_MS + 60_000);

  // Invocation of Skyramp Client
  const client = new SkyrampClient();
  // Definition of authentication header
  const headers: Record<string, string> = {};
  if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
    headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
  }

  // (1) Make sure at least one item exists.
  const itemName = uniqueSuffix("slow-report");
  const itemsPostRequestBody = `{
    "name": "slow-report-x"
  }`;
  const itemsPostResponse = await client.sendRequest({
    url: URL_localhost,
    path: "/api/items",
    method: "POST",
    body: itemsPostRequestBody,
    headers: headers,
    dataOverride: { name: itemName },
  });
  assert.strictEqual(itemsPostResponse.statusCode, 201, "status code");
  assert.strictEqual(JSON.parse(itemsPostResponse.responseBody).name, itemName);

  // (2) Send the slow report request without awaiting it.
  let slowAnswered = false;
  const t0 = Date.now();
  const slowRequest = client
    .sendRequest({
      url: URL_localhost,
      path: "/api/items/slow",
      method: "GET",
      headers: headers,
    })
    .then((response: any) => {
      slowAnswered = true;
      return response;
    });
  const slowGet = within(SLOW_LIMIT_MS, "GET /api/items/slow", slowRequest);
  slowGet.catch(() => undefined);

  // (3) While it waits, the server keeps answering other requests.
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const healthResponse: any = await within(
    5_000,
    "GET /health",
    client.sendRequest({ url: URL_localhost, path: "/health", method: "GET", headers: headers })
  );
  assert.strictEqual(healthResponse.statusCode, 200, "health status code");
  assert.deepStrictEqual(JSON.parse(healthResponse.responseBody), { status: "ok" });
  const itemsWhileWaiting: any = await within(
    5_000,
    "GET /api/items",
    client.sendRequest({ url: URL_localhost, path: "/api/items", method: "GET", headers: headers })
  );
  assert.strictEqual(itemsWhileWaiting.statusCode, 200, "items status code");
  assert.ok(Array.isArray(JSON.parse(itemsWhileWaiting.responseBody)), "items body is an array");
  assert.strictEqual(slowAnswered, false, "slow report answered before the other requests");

  // (4) The report arrives after the six-minute wait.
  const slowGetResponse: any = await slowGet;
  const elapsed = Date.now() - t0;
  assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
  assert.ok(contentType(slowGetResponse).startsWith("application/json"), `content-type ${contentType(slowGetResponse)}`);
  assert.ok(elapsed >= SLOW_WAIT_MS - 1_000, `answered after ${elapsed} ms, before the 6-minute wait`);
  assert.ok(elapsed < SLOW_LIMIT_MS, `answered after ${elapsed} ms`);
  const report = JSON.parse(slowGetResponse.responseBody);
  assert.deepStrictEqual(Object.keys(report), ["count"]);
  assert.strictEqual(typeof report.count, "number");
  assert.ok(Number.isInteger(report.count), `count ${report.count} is not an integer`);

  // (5) The count equals the number of items.
  const itemsGetResponse: any = await client.sendRequest({
    url: URL_localhost,
    path: "/api/items",
    method: "GET",
    headers: headers,
  });
  assert.strictEqual(itemsGetResponse.statusCode, 200, "status code");
  const items = JSON.parse(itemsGetResponse.responseBody);
  assert.ok(items.some((item: { name: string }) => item.name === itemName), "created item is listed");
  assert.ok(report.count >= 1, `count ${report.count}`);
  assert.strictEqual(report.count, items.length);
});
