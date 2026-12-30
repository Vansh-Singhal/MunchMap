const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createApolloGraphqlServer } = require("../dist/graphql/createApolloGraphqlServer");

let upstream, apollo, expected, upstreamError;
const oldUrl = process.env.ORDER_SERVICE_URL;
const orderId = "507f1f77bcf86cd799439021", vendorId = "507f1f77bcf86cd799439022";
const userId = "507f1f77bcf86cd799439023", menuItemId = "507f1f77bcf86cd799439024";
const order = { _id: orderId, orderNumber: 41, dailyNumber: 3, orderDate: "2026-12-27", user: userId, vendor: vendorId,
  items: [{ menuItemId, name: "Sandwich", price: 49.99, quantity: 2 }], totalPrice: 99.98, currency: "INR",
  status: "pending", createdAt: "2026-12-27T00:00:00.000Z", updatedAt: "2026-12-27T00:00:00.000Z" };
const contextValue = { cookies: { token: "order-token" }, req: {}, res: {}, headers: {} };

before(async () => {
  upstream = http.createServer(async (req, res) => {
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      assert.equal(req.method, expected.method);
      assert.equal(req.url, "/api/orders" + expected.path);
      assert.equal(req.headers.cookie, "token=order-token");
      assert.deepEqual(body ? JSON.parse(body) : undefined, expected.body);
      res.writeHead(expected.status ?? 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(expected.response ?? { success: true, message: "OK", order }));
    } catch (error) {
      upstreamError = error;
      res.writeHead(500);
      res.end("{}");
    }
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  process.env.ORDER_SERVICE_URL = "http://127.0.0.1:" + upstream.address().port + "/api/orders/";
  apollo = await createApolloGraphqlServer();
});
after(async () => {
  if (apollo) await apollo.stop();
  if (upstream) await new Promise((resolve) => upstream.close(resolve));
  if (oldUrl === undefined) delete process.env.ORDER_SERVICE_URL; else process.env.ORDER_SERVICE_URL = oldUrl;
});
const run = async (query, variables = {}) => {
  const result = await apollo.executeOperation({ query, variables }, { contextValue });
  assert.equal(upstreamError, undefined);
  return result.body.singleResult;
};
const execute = async (query, variables) => {
  const result = await run(query, variables);
  assert.equal(result.errors, undefined);
  return JSON.parse(JSON.stringify(result.data));
};

test("order operations keep the REST contract and forward the cookie", async () => {
  const items = [{ menuItemId, quantity: 2 }], idempotencyKey = "4f9c1b52-6a57-4a37-9a51-0d1d8a3c0f11";
  for (const operation of [
    { name: "createOrder", type: "CreateOrderInput!", input: { idempotencyKey, vendorId, items }, method: "POST", path: "", body: { idempotencyKey, vendorId, items } },
    { name: "getOrderById", kind: "query", type: "OrderIdInput!", input: { orderId }, method: "GET", path: "/" + orderId },
    { name: "updateOrderStatus", type: "UpdateOrderStatusInput!", input: { orderId, status: "accepted" }, method: "PATCH", path: "/" + orderId + "/status", body: { status: "accepted" } },
    { name: "cancelMyOrder", type: "OrderIdInput!", input: { orderId }, method: "PATCH", path: "/" + orderId + "/cancel" },
  ]) {
    expected = operation;
    const data = await execute(`${operation.kind ?? "mutation"}($input: ${operation.type}) { ${operation.name}(input: $input) {
      success order { _id orderNumber dailyNumber orderDate user vendor items { menuItemId name price quantity }
      totalPrice currency status createdAt updatedAt } } }`, { input: operation.input });
    assert.deepEqual(data[operation.name], { success: true, order });
  }
});

test("order lists forward pagination", async () => {
  for (const [name, path] of [["myOrders", "/me"], ["outletOrders", "/outlet"], ["getAllOrders", ""]]) {
    for (const input of [undefined, { offset: 2, limit: 3 }]) {
      const { offset, limit } = input ?? { offset: 0, limit: 10 };
      expected = { method: "GET", path: `${path}?offset=${offset}&limit=${limit}`,
        response: { success: true, message: "OK", orders: [order], total: 5, offset, limit, count: 1 } };
      const data = await execute(`query($input: OrderPaginationInput) { ${name}(input: $input) { total offset limit count orders { _id } } }`, { input });
      assert.deepEqual(data[name], { total: 5, offset, limit, count: 1, orders: [{ _id: orderId }] });
    }
  }
});

test("order failures stay structured and unsupported input is rejected", async () => {
  const errors = [{ field: "orderId", message: "Invalid ID" }];
  for (const status of [400, 401, 403, 404, 409, 503]) {
    expected = { method: "GET", path: "/" + orderId, status,
      response: { success: false, message: "Rejected", ...(status === 400 ? { errors } : {}) } };
    const { getOrderById } = await execute("query($input: OrderIdInput!) { getOrderById(input: $input) { success message order { _id } errors { field message } } }", { input: { orderId } });
    assert.deepEqual(getOrderById, { success: false, message: "Rejected", order: null, errors: status === 400 ? errors : null });
  }
  const confirm = await run("mutation($input: UpdateOrderStatusInput!) { updateOrderStatus(input: $input) { success } }", { input: { orderId, status: "confirmed" } });
  assert.ok(confirm.errors.length);
  const priced = await run("mutation($input: CreateOrderInput!) { createOrder(input: $input) { success } }",
    { input: { idempotencyKey: "key", vendorId, items: [{ menuItemId, quantity: 1, price: 1 }] } });
  assert.ok(priced.errors.length);
});
