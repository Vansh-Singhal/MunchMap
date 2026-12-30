const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");

process.env.ALLOWED_ORIGINS = "http://localhost:5173, https://app.example.test";
process.env.REQUEST_LIMIT_PER_MINUTE = "5";
process.env.TRUST_PROXY = "1";
const { createApp } = require("../dist/index");
const { createApolloGraphqlServer } = require("../dist/graphql/createApolloGraphqlServer");
const { createRequestLimiter } = require("../dist/middlewares/requestLimit");
const { getAllowedOrigins } = require("../dist/utils/config");

let apollo, server, url, upstream, forwarded, visitor = 0;
before(async () => {
  upstream = http.createServer((req, res) => {
    forwarded = req.headers["x-forwarded-for"];
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, message: "OK" }));
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  process.env.USER_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}/api`;
  apollo = await createApolloGraphqlServer();
  await apollo.start();
  server = createApp(apollo, createRequestLimiter()).listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${server.address().port}/graphql`;
});
after(async () => {
  await apollo.stop();
  await Promise.all([server, upstream].map((item) => new Promise((resolve) => item.close(resolve))));
});

const send = (query, { address = `10.0.0.${++visitor}`, headers, body } = {}) => fetch(url, {
  method: "POST", body: body ?? JSON.stringify({ query }),
  headers: { "Content-Type": "application/json", "X-Forwarded-For": address, ...headers },
});
const errorOf = async (query) => {
  const response = await send(query);
  assert.equal(response.status, 400);
  return (await response.json()).errors[0];
};

test("only listed websites may use the gateway from a browser", async () => {
  for (const [origin, allowed] of [["http://localhost:5173", true], ["https://app.example.test", true],
    ["https://evil.example.test", false], ["null", false]]) {
    const response = await fetch(url, { method: "OPTIONS", headers: { Origin: origin,
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
    assert.equal(response.headers.get("access-control-allow-origin"), allowed ? origin : null);
  }
  const { headers } = await send("{ __typename }", { headers: { Origin: "http://localhost:5173" } });
  assert.equal(headers.get("access-control-allow-credentials"), "true");
  const previous = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = "https://app.example.test/";
  assert.throws(getAllowedOrigins, /https:\/\/host/);
  process.env.ALLOWED_ORIGINS = previous;
});

test("the request limit counts each visitor separately and reaches browsers as readable errors", async () => {
  const headers = { Origin: "http://localhost:5173" };
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await send("{ __typename }", { address: "10.1.1.1" })).status, 200);
  }
  const limited = await send("{ __typename }", { address: "10.1.1.1", headers });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal(limited.headers.get("access-control-allow-origin"), headers.Origin);
  assert.equal((await limited.json()).errors[0].extensions.code, "RATE_LIMITED");
  assert.equal((await send("{ __typename }", { address: "10.9.9.9, 10.1.1.1" })).status, 429);
  assert.equal((await send("{ __typename }", { address: "10.1.1.2" })).status, 200);
});

test("the visitor's address is passed to UserService", async () => {
  await send("{ currentUser { success } }", { address: "spoofed, 203.0.113.9" });
  assert.equal(forwarded, "203.0.113.9");
});

test("oversized queries are refused, including through fragments and aliases", async () => {
  const deep = "{ user ".repeat(9) + "{ _id }" + " }".repeat(9);
  assert.match((await errorOf(`{ currentUser ${deep} }`)).message, /at most 8 levels/);
  const logins = Array.from({ length: 11 }, (_, index) =>
    `a${index}: loginUser(input: { email: "a@example.test", password: "x", role: "student" }) { success }`).join(" ");
  assert.match((await errorOf(`mutation { ${logins} }`)).message, /at most 10 operations/);
  assert.match((await errorOf(`mutation { ...All } fragment All on Mutation { ${logins} }`)).message, /at most 10 operations/);
  const wide = Array.from({ length: 8 }, (_, index) => `u${index}: user { a: _id b: name c: email d: role }`).join(" ");
  const fragments = `query { ${Array.from({ length: 10 }, (_, i) => `q${i}: currentUser { ...W ...X }`).join(" ")} }
    fragment W on UserResponse { ${wide} } fragment X on UserResponse { ${wide.replace(/u(\d)/g, "v$1")} }`;
  assert.match((await errorOf(fragments)).message, /at most 500 fields/);
  assert.match((await errorOf(`{ currentUser { ${"success ".repeat(1100)} } }`)).message, /tokens/);
  assert.match((await errorOf("{ currentUser { ...Loop } } fragment Loop on UserResponse { ...Loop }")).message, /itself/);
});

test("schema tools still work and malformed bodies get a plain error", async () => {
  const { getIntrospectionQuery } = require("graphql");
  assert.equal((await send(getIntrospectionQuery())).status, 200);
  const malformed = await send("", { body: "{" });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { errors: [{ message: "Invalid request body" }] });
});
