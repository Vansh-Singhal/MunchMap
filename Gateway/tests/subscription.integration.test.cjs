const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { WebSocket } = require("ws");
const { createClient } = require("graphql-ws");
const { createGraphqlSchema } = require("../dist/graphql/createApolloGraphqlServer");
const { createSubscriptionServer } = require("../dist/graphql/createSubscriptionServer");
const { broadcastEvent, livePubSub } = require("../dist/graphql/utils/livePubSub");

const orderId = "507f1f77bcf86cd799439021", vendorId = "507f1f77bcf86cd799439022";
const event = { eventId: "event-1", type: "order.accepted", orderId, vendorId, confirmed: true };
const orderQuery = `subscription { orderUpdated(input: { orderId: "${orderId}" }) { success order { _id status } } }`;
const outletQuery = "subscription { outletOrderUpdated { success order { _id status } } }";
const previous = { order: process.env.ORDER_SERVICE_URL, vendor: process.env.VENDOR_SERVICE_URL, origins: process.env.ALLOWED_ORIGINS };
let upstream, gateway, sockets, port, status = "pending", retryAfter = 0;

before(async () => {
  upstream = http.createServer((req, res) => {
    const send = (code, data) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const role = req.headers.cookie?.replace("token=", "");
    if (req.url === "/api/vendor/me") {
      return role === "vendor" ? send(200, { success: true, message: "OK", vendor: { _id: vendorId } })
        : send(403, { success: false, message: "Vendor access required" });
    }
    if (role !== "student" && role !== "vendor") return send(404, { success: false, message: "Order not found" });
    return send(200, { success: true, message: "OK", order: { _id: orderId, status } });
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const url = "http://127.0.0.1:" + upstream.address().port;
  process.env.ORDER_SERVICE_URL = url + "/api/orders";
  process.env.VENDOR_SERVICE_URL = url + "/api/vendor";
  process.env.ALLOWED_ORIGINS = "https://app.example.test";
  gateway = http.createServer();
  sockets = createSubscriptionServer(gateway, createGraphqlSchema(), async () => retryAfter);
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  port = gateway.address().port;
});
after(async () => {
  for (const socket of sockets.clients) socket.terminate();
  await new Promise((resolve) => gateway.close(resolve));
  await new Promise((resolve) => upstream.close(resolve));
  for (const [key, value] of [["ORDER_SERVICE_URL", previous.order], ["VENDOR_SERVICE_URL", previous.vendor], ["ALLOWED_ORIGINS", previous.origins]]) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

const connect = (token, origin) => createClient({
  url: `ws://127.0.0.1:${port}/graphql`, retryAttempts: 0,
  webSocketImpl: class extends WebSocket {
    constructor(url, protocols) {
      super(url, protocols, { headers: { ...(token ? { Cookie: "token=" + token } : {}), ...(origin ? { Origin: origin } : {}) } });
    }
  },
});
const subscribed = async (count) => {
  for (let attempt = 0; attempt < 100 && Object.keys(livePubSub.subscriptions).length !== count; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(Object.keys(livePubSub.subscriptions).length, count);
};
const firstResult = async (client, query) => {
  try {
    for await (const result of client.iterate({ query })) return JSON.parse(JSON.stringify(result));
  } catch (error) {
    return { failed: error };
  } finally {
    await client.dispose();
  }
};

test("students and outlets receive the current order when an event arrives", async () => {
  const student = firstResult(connect("student"), orderQuery);
  const outlet = firstResult(connect("vendor"), outletQuery);
  await subscribed(2);
  await broadcastEvent({ ...event, orderId: "507f1f77bcf86cd799439099", vendorId: "507f1f77bcf86cd799439098" });
  await broadcastEvent({ ...event, orderId: "507f1f77bcf86cd799439099", confirmed: false });
  status = "accepted";
  await broadcastEvent(event);
  const update = { success: true, order: { _id: orderId, status: "accepted" } };
  assert.deepEqual(await student, { data: { orderUpdated: update } });
  assert.deepEqual(await outlet, { data: { outletOrderUpdated: update } });
  await subscribed(0);
});

test("subscriptions are refused without access to the order or an outlet", async () => {
  for (const [token, query, message] of [[undefined, orderQuery, "Order not found"], ["student", outletQuery, "Vendor access required"]]) {
    const result = await firstResult(connect(token), query);
    assert.equal((result.errors ?? result.failed)[0].message, message);
  }
  assert.equal(Object.keys(livePubSub.subscriptions).length, 0);
});

test("queries and mutations are not served over WebSocket", async () => {
  const result = await firstResult(connect("student"), "mutation { logoutUser { success } }");
  assert.match((result.errors ?? result.failed)[0].message, /Only subscriptions/);
});

test("browser connections are limited to the gateway and allowed origins", async () => {
  const refused = await firstResult(connect("student", "https://evil.example.test"), orderQuery);
  assert.equal(refused.failed.code, 4403);
  for (const origin of [`http://127.0.0.1:${port}`, "https://app.example.test"]) {
    const result = firstResult(connect("student", origin), orderQuery);
    await subscribed(1);
    await broadcastEvent(event);
    assert.equal((await result).data.orderUpdated.success, true);
    await subscribed(0);
  }
});

test("query and request limits also apply to subscriptions", async () => {
  const nested = "{ order ".repeat(9) + "{ _id }" + " }".repeat(9);
  for (const [query, message] of [
    [`subscription { orderUpdated(input: { orderId: "${orderId}" }) ${nested} }`, /at most 8 levels/],
    [`subscription { outletOrderUpdated { ${"success ".repeat(1000)} } }`, /tokens/],
    ["subscription {", /Syntax Error/],
  ]) {
    const result = await firstResult(connect("student"), query);
    assert.ok((result.errors ?? result.failed).some((error) => message.test(error.message)));
  }
  retryAfter = 5;
  const refused = await firstResult(connect("student"), orderQuery);
  retryAfter = 0;
  assert.equal(refused.failed.code, 4403);
});

test("one connection can only hold a limited number of subscriptions", async () => {
  const client = connect("student");
  const errors = [];
  for (let index = 0; index < 21; index += 1) {
    client.subscribe({ query: orderQuery }, { next() {}, complete() {}, error: (error) => errors.push(error) });
  }
  await subscribed(20);
  assert.match(errors[0][0].message, /at most 20/);
  await client.dispose();
  await subscribed(0);
});
