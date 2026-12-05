// Contract tests for GET /api/items/slow, the slow items report.
// Started from a Skyramp draft (skyramp generate contract rest .../api/items/slow --method GET).
// Each test sends its own report request, which the server answers only after 6 minutes,
// so the three run in parallel and each gets a 9-minute timeout.

// Import of required libraries
const { test, SkyrampClient, checkSchema, getBaseUrl, getResponseValue } = require('@skyramp/skyramp');
const assert = require('assert');

// URL for test requests
const URL = getBaseUrl("SKYRAMP_TEST_SERVICE_URL_APP", "http://localhost:3000");

// The server waits 360 s before answering; the client allows it 480 s.
const SERVER_WAIT_MS = 360_000;
const CLIENT_LIMIT_MS = 480_000;

test.describe.configure({ mode: 'parallel' });

function authHeaders(): Record<string, string> {
  // Definition of authentication header. No session cookie is sent: the report is anonymous.
  const headers: Record<string, string> = {};
  if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
    headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
  }
  return headers;
}

async function getItems(client: any) {
  const response = await client.sendRequest({
    url: URL,
    path: "/api/items",
    method: "GET",
    headers: authHeaders()
  });
  assert.strictEqual(response.statusCode, 200, 'GET /api/items status code');
  const items = JSON.parse(response.responseBody);
  assert.ok(Array.isArray(items), 'GET /api/items answers a JSON array');
  return items;
}

function sendSlowReport(client: any) {
  // Execute Request
  return client.sendRequest({
    url: URL,
    path: "/api/items/slow",
    method: "GET",
    headers: authHeaders()
  });
}

function contentType(response: any): string {
  const headers = response.responseHeaders || {};
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
  const value = key ? headers[key] : '';
  return Array.isArray(value) ? value.join(';') : String(value);
}

test('slow report answers 200 with the number of items in the table', async () => {
  test.setTimeout(540_000);
  // Invocation of Skyramp Client
  const client = new SkyrampClient();
  const uniq = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Seed two items so the count cannot be a hard-coded 0.
  for (const n of [1, 2]) {
    const created = await client.sendRequest({
      url: URL,
      path: "/api/items",
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: `slow-report-${uniq}-${n}` })
    });
    assert.strictEqual(created.statusCode, 201, `POST /api/items #${n} status code`);
  }

  // Expected Response Body
  const expectedSlowGetResponseBody = `{
    "count": 3
  }`;

  const slowGetResponse = await sendSlowReport(client);
  const items = await getItems(client);

  // Generated Assertions
  assert.strictEqual(slowGetResponse.statusCode, 200, 'status code');
  assert.ok(checkSchema(slowGetResponse, expectedSlowGetResponseBody), 'schema should match');
  assert.match(contentType(slowGetResponse), /application\/json/, 'content type');
  const count = getResponseValue(slowGetResponse, "count");
  assert.strictEqual(typeof count, 'number', 'count is a JSON number, not a string');
  assert.ok(Number.isInteger(count), 'count is an integer');
  assert.deepStrictEqual(JSON.parse(slowGetResponse.responseBody), { count: items.length },
    'body is exactly {count: <length of GET /api/items>}');
  assert.ok(count >= 2, 'the two seeded items are counted');
  for (const n of [1, 2]) {
    assert.ok(items.some((i: any) => i.name === `slow-report-${uniq}-${n}`), `seeded item ${n} is listed`);
  }
});

test('slow report does not answer before six minutes have passed', async () => {
  test.setTimeout(540_000);
  const client = new SkyrampClient();

  const started = performance.now();
  const slowGetResponse = await sendSlowReport(client);
  const elapsedMs = performance.now() - started;

  assert.strictEqual(slowGetResponse.statusCode, 200, 'status code');
  assert.ok(elapsedMs >= SERVER_WAIT_MS - 1_000, `answered after ${elapsedMs} ms, expected >= 359000 ms`);
  assert.ok(elapsedMs <= CLIENT_LIMIT_MS, `answered after ${elapsedMs} ms, expected <= 480000 ms`);
});

test('server keeps answering other requests while a slow report is pending', async () => {
  test.setTimeout(540_000);
  const client = new SkyrampClient();

  let slowSettled = false;
  const slowPending = sendSlowReport(client).finally(() => { slowSettled = true; });

  // The plan sends the other requests once the report has been pending for ~5 s.
  await new Promise((r) => setTimeout(r, 5_000));
  assert.strictEqual(slowSettled, false, 'the slow report is still pending');

  let t0 = performance.now();
  const health = await client.sendRequest({ url: URL, path: "/health", method: "GET", headers: authHeaders() });
  const healthMs = performance.now() - t0;
  assert.strictEqual(health.statusCode, 200, 'GET /health status code');
  assert.deepStrictEqual(JSON.parse(health.responseBody), { status: 'ok' }, 'GET /health body');
  assert.ok(healthMs < 5_000, `GET /health answered in ${healthMs} ms, expected < 5000 ms`);

  t0 = performance.now();
  await getItems(client);
  const itemsMs = performance.now() - t0;
  assert.ok(itemsMs < 5_000, `GET /api/items answered in ${itemsMs} ms, expected < 5000 ms`);
  assert.strictEqual(slowSettled, false, 'the slow report was still pending during both requests');

  const slowGetResponse = await slowPending;
  assert.strictEqual(slowGetResponse.statusCode, 200, 'slow report status code');
});
