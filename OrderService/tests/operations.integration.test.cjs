const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { isDatabaseReady } = require("../dist/config/dbconfig");
const { createApp } = require("../dist/index");
const { fetchService } = require("../dist/utils/serviceApi");
const { getRequestId, withRequestId } = require("../dist/utils/logger");
const { serveUntilStopped, startOperations } = require("../dist/utils/operations");

let mongo, server, operations, baseUrl;
const read = async (path) => {
  const response = await fetch(`http://127.0.0.1:${operations.address().port}${path}`);
  return [response.status, await response.text()];
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  const free = http.createServer().listen(0);
  await once(free, "listening");
  process.env.OPERATIONS_PORT = String(free.address().port);
  await new Promise((resolve) => free.close(resolve));
  operations = startOperations(isDatabaseReady);
  await once(operations, "listening");
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await Promise.all([server, operations].map((value) => new Promise((resolve) => value.close(resolve))));
  await mongoose.disconnect();
  await mongo.stop();
});

test("a service is ready only while its database answers", async () => {
  assert.deepEqual(await read("/health/live"), [200, "live"]);
  assert.equal((await read("/health/ready"))[0], 503);
  serveUntilStopped(server, async () => undefined);
  assert.equal((await read("/health/ready"))[0], 503);
  await mongoose.connect(mongo.getUri());
  assert.equal((await read("/health/ready"))[0], 200);
  assert.match((await read("/metrics"))[1], /service_ready 1/);
  await mongoose.disconnect();
  assert.equal((await read("/health/ready"))[0], 503);
  assert.equal((await read("/health/live"))[0], 200);
});

test("requests are measured by route, never by ID, and health is not public", async () => {
  await fetch(baseUrl + "/api/orders/" + "a".repeat(24));
  const [, metrics] = await read("/metrics");
  assert.match(metrics, /http_request_duration_seconds_count\{method="GET",route="\/api\/orders",status="401"\} 1/);
  assert.doesNotMatch(metrics, /aaaaaaaa/);
  for (const path of ["/metrics", "/health/live"]) assert.equal((await fetch(baseUrl + path)).status, 404);
});

test("calls to other services carry the request ID", async () => {
  const seen = [];
  const other = http.createServer((req, res) => {
    seen.push(req.headers["x-request-id"]);
    res.end(JSON.stringify({ success: true }));
  }).listen(0, "127.0.0.1");
  await once(other, "listening");
  const call = () => fetchService(`http://127.0.0.1:${other.address().port}/`, "Outlet");
  await Promise.all(["first-request", "second-request"].map((requestId) => withRequestId(requestId, call)));
  assert.deepEqual(seen.sort(), ["first-request", "second-request"]);
  assert.notEqual(getRequestId(), getRequestId());
  await new Promise((resolve) => other.close(resolve));
});
