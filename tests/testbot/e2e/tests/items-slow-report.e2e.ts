// Contract tests for the slow items report, GET /api/items/slow.
// Started from a Skyramp draft (skyramp generate contract rest .../api/items/slow --method GET
// --framework playwright --language javascript --response-status-code 200).
//
// The report waits 6 minutes before it answers, so each test here gets a 450 s timeout,
// and the two tests run side by side so the file takes about 6 minutes, not 12.
// Items have no delete route: the items these tests create stay in the app, named
// "slow-report-<uuid>" and "during-slow-<uuid>".

import { test } from "@playwright/test";
import { SkyrampClient, checkSchema, getBaseUrl } from "@skyramp/skyramp";
import assert from "assert";
import { randomUUID } from "crypto";

// URL for test requests
const URL = getBaseUrl("SKYRAMP_TEST_SERVICE_URL_APP", "http://localhost:3000");

// The route waits 360 s before it answers.
const SLOW_WAIT_MS = 360_000;

test.describe.configure({ mode: "parallel", timeout: 450_000 });

function authHeaders(): { [name: string]: string } {
    // Definition of authentication header
    const headers: { [name: string]: string } = {};
    if (process.env.SKYRAMP_TEST_TOKEN && process.env.SKYRAMP_TEST_TOKEN != "") {
        headers["Authorization"] = "Bearer " + process.env.SKYRAMP_TEST_TOKEN;
    }
    return headers;
}

function headerValue(headers: { [name: string]: string } | undefined, name: string): string {
    const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? String(headers![key]) : "";
}

async function listItems(client: SkyrampClient): Promise<Array<{ id: number; name: string }>> {
    const response = await client.sendRequest({ url: URL, path: "/api/items", method: "GET", headers: authHeaders() });
    assert.strictEqual(response.statusCode, 200, "GET /api/items status code");
    const items = JSON.parse(response.responseBody);
    assert.ok(Array.isArray(items), "GET /api/items answers a JSON array");
    return items;
}

async function createItem(client: SkyrampClient, name: string) {
    const response = await client.sendRequest({
        url: URL,
        path: "/api/items",
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
    });
    return response;
}

// contract test for /api/items/slow GET
test("slow report answers 200 with the item count, only after 6 minutes", async () => {
    // Invocation of Skyramp Client
    const client = new SkyrampClient();

    const name = `slow-report-${randomUUID()}`;
    const created = await createItem(client, name);
    assert.strictEqual(created.statusCode, 201, "POST /api/items status code");
    const before = await listItems(client);
    assert.ok(before.some((item) => item.name === name), "the item just created is listed");

    // Expected Response Body
    const expectedSlowGetResponseBody = `{
        "count": 3
    }`;

    // Execute Request
    const startedAt = Date.now();
    const slowGetResponse = await client.sendRequest({
        url: URL,
        path: "/api/items/slow",
        method: "GET",
        headers: authHeaders(),
    });
    const elapsedMs = Date.now() - startedAt;

    const after = await listItems(client);

    // The answer comes no earlier than 6 minutes after the request, and before the 420 s client limit.
    assert.ok(elapsedMs >= SLOW_WAIT_MS - 500, `answered after ${elapsedMs} ms, expected >= ${SLOW_WAIT_MS} ms`);
    assert.ok(elapsedMs < 420_000, `answered after ${elapsedMs} ms, expected < 420000 ms`);

    // A complete 200 JSON response
    assert.strictEqual(slowGetResponse.statusCode, 200, "status code");
    assert.match(headerValue(slowGetResponse.responseHeaders, "content-type"), /^application\/json/, "content type");
    assert.ok(checkSchema(slowGetResponse, expectedSlowGetResponseBody), "schema should match");
    const body = JSON.parse(slowGetResponse.responseBody);
    assert.deepStrictEqual(Object.keys(body), ["count"], "body has only the key count");
    assert.strictEqual(typeof body.count, "number", "count is a JSON number");
    assert.ok(Number.isInteger(body.count), "count is an integer");

    // count is the number of stored items: between the list read before the report and the one right after
    assert.ok(
        body.count >= before.length && body.count <= after.length,
        `count ${body.count} should be between ${before.length} and ${after.length}`,
    );
});

test("other routes keep answering while a slow report is pending", async () => {
    // Invocation of Skyramp Client
    const client = new SkyrampClient();

    const startedAt = Date.now();
    const slowPending = client.sendRequest({
        url: URL,
        path: "/api/items/slow",
        method: "GET",
        headers: authHeaders(),
    });
    // Keep a rejection of the pending request from going unhandled before it is awaited.
    slowPending.catch(() => undefined);

    // Wait until the slow request has reached the server: a quick request sent after it gets its answer.
    await listItems(client);

    // GET /api/items answers 200 with an array within a few seconds
    const listStart = Date.now();
    const before = await listItems(client);
    assert.ok(Date.now() - listStart < 10_000, "GET /api/items answered within 10 s");

    // POST /api/items answers 201 with the created item within a few seconds
    const name = `during-slow-${randomUUID()}`;
    const postStart = Date.now();
    const created = await createItem(client, name);
    assert.ok(Date.now() - postStart < 10_000, "POST /api/items answered within 10 s");
    assert.strictEqual(created.statusCode, 201, "POST /api/items status code");
    const item = JSON.parse(created.responseBody);
    assert.strictEqual(item.name, name, "created item name");
    assert.strictEqual(typeof item.id, "number", "created item id");
    assert.ok(!Number.isNaN(Date.parse(item.created_at)), "created item created_at");
    assert.deepStrictEqual(Object.keys(item).sort(), ["created_at", "id", "name"], "created item fields");

    // Both answered while the slow report was still pending
    assert.ok(Date.now() - startedAt < SLOW_WAIT_MS, "quick requests answered before the report did");

    const slowGetResponse = await slowPending;
    assert.strictEqual(slowGetResponse.statusCode, 200, "slow report status code");
    const body = JSON.parse(slowGetResponse.responseBody);
    // The count is taken after the wait, so it includes the item created during it.
    assert.ok(body.count >= before.length + 1, `count ${body.count} should be >= ${before.length + 1}`);
});
