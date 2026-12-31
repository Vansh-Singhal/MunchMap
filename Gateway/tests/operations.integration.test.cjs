const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { traceServiceCalls } = require("../dist/config/httpClient");
const { createApolloGraphqlServer } = require("../dist/graphql/createApolloGraphqlServer");
const { createApp } = require("../dist/index");
const { checkSecrets } = require("../dist/utils/config");

let upstream, server, apollo, baseUrl, seen;

before(async () => {
  upstream = http.createServer((req, res) => {
    seen.push([req.url, req.headers["x-request-id"]]);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, message: "OK", vendors: [], menuItems: [] }));
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  process.env.VENDOR_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}/vendor`;
  apollo = await createApolloGraphqlServer();
  await apollo.start();
  traceServiceCalls();
  server = createApp(apollo, async () => 0).listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await apollo.stop();
  await Promise.all([server, upstream].map((value) => new Promise((resolve) => value.close(resolve))));
});
const send = async (query, headers) => fetch(baseUrl + "/graphql", { method: "POST", body: JSON.stringify({ query }),
  headers: { "Content-Type": "application/json", ...headers } });

test("every service call of a request carries one ID made by the gateway", async () => {
  seen = [];
  const response = await send("{ a: getAllVendors { success } b: getAllVendors(input: { offset: 1, approval: pending }) { success } }",
    { "X-Request-Id": "chosen-by-client" });
  const requestId = response.headers.get("x-request-id");
  assert.match(requestId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(seen.map(([, id]) => id), [requestId, requestId]);
  assert.ok(seen.some(([url]) => url.includes("approval=pending")));
  await send("{ getAllVendors { success } }");
  assert.notEqual(seen[2][1], requestId);
});

test("health and metrics are not on the public port", async () => {
  for (const path of ["/metrics", "/health/live", "/health/ready"]) assert.equal((await fetch(baseUrl + path)).status, 404);
});

test("production refuses local secrets", () => {
  Object.assign(process.env, { NODE_ENV: "production", RABBITMQ_URL: "amqp://munchmap:munchmap-local@rabbitmq:5672" });
  assert.throws(checkSecrets, /RABBITMQ_URL still has/);
  delete process.env.NODE_ENV;
  delete process.env.RABBITMQ_URL;
});
