const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../dist/index");
const Order = require("../dist/models/Order").default;
const { indiaDate } = require("../dist/utils/orderDate");

process.env.JWT_KEY = "order-integration-test-key";
process.env.ORDER_LIMIT_PER_MINUTE = "1000";
const id = () => new mongoose.Types.ObjectId().toString();
const studentId = id(), otherStudentId = id(), adminId = id();
const ownerId = id(), otherOwnerId = id();
const outletId = id(), otherOutletId = id(), closedOutletId = id();
const sandwichId = id(), teaId = id(), soldOutId = id(), otherItemId = id();
const token = (account, role, options = { expiresIn: "1h" }) =>
  jwt.sign({ id: account, role }, process.env.JWT_KEY, options);
const student = token(studentId, "student"), otherStudent = token(otherStudentId, "student");
const owner = token(ownerId, "vendor"), otherOwner = token(otherOwnerId, "vendor");
const admin = token(adminId, "admin");

const outlets = [
  { _id: outletId, outletName: "Campus Cafe", user: ownerId, isActive: true, isOpen: true },
  { _id: otherOutletId, outletName: "Juice Bar", user: otherOwnerId, isActive: true, isOpen: true },
  { _id: closedOutletId, outletName: "Closed Cafe", user: id(), isActive: true, isOpen: false },
];
const menu = [
  { _id: sandwichId, vendor: outletId, name: "Sandwich", price: 49.99, currency: "INR", isAvailable: true },
  { _id: teaId, vendor: outletId, name: "Tea", price: 0.29, currency: "INR", isAvailable: true },
  { _id: soldOutId, vendor: outletId, name: "Cake", price: 80, currency: "INR", isAvailable: false },
  { _id: otherItemId, vendor: otherOutletId, name: "Juice", price: 30, currency: "INR", isAvailable: true },
];

let mongo, server, upstream, baseUrl, upstreamMode, leakedCookie, cachedLookup;
const request = async (path, { method = "GET", body, auth } = {}) => {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(auth ? { Cookie: "token=" + auth } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
};
const place = (auth = student, body = { vendorId: outletId, items: [{ menuItemId: sandwichId, quantity: 1 }] }) =>
  request("/", { method: "POST", body: { idempotencyKey: randomUUID(), ...body }, auth });
const setStatus = (orderId, status, auth = owner) =>
  request("/" + orderId + "/status", { method: "PATCH", body: { status }, auth });
const { handleEvent } = require("../dist/controllers/eventController");
const pay = async (order) => {
  await handleEvent({ type: "payment.succeeded", orderId: order._id, amountPaise: Math.round(order.totalPrice * 100) });
  return order;
};
const cancel = (orderId, auth = student) => request("/" + orderId + "/cancel", { method: "PATCH", auth });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Order.init();
  upstream = http.createServer((req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.headers["cache-control"] !== "no-cache") cachedLookup = req.url;
    if (upstreamMode === "failure") return send(500, { message: "private upstream failure" });
    if (upstreamMode === "invalid") return send(200, { success: true, vendor: {}, menu: {} });
    if (req.url === "/api/vendor/me") {
      const { id: account } = jwt.verify(req.headers.cookie.replace("token=", ""), process.env.JWT_KEY);
      const outlet = outlets.find((value) => value.user === account);
      return outlet ? send(200, { success: true, vendor: outlet }) : send(404, { success: false });
    }
    if (req.headers.cookie) leakedCookie = req.url;
    const key = req.url.split("/").pop();
    const vendor = outlets.find((value) => value._id === key && value.isActive);
    const item = menu.find((value) => value._id === key);
    if (req.url.startsWith("/api/vendor/") && vendor) return send(200, { success: true, vendor });
    if (req.url.startsWith("/api/menu/") && item) return send(200, { success: true, menu: item });
    return send(404, { success: false });
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const upstreamUrl = "http://127.0.0.1:" + upstream.address().port;
  process.env.VENDOR_SERVICE_URL = upstreamUrl + "/api/vendor";
  process.env.MENU_SERVICE_URL = upstreamUrl + "/api/menu/";
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = "http://127.0.0.1:" + server.address().port + "/api/orders";
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (upstream) await new Promise((resolve) => upstream.close(resolve));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});
beforeEach(async () => {
  upstreamMode = undefined;
  await Order.deleteMany({});
});

test("order routes require a valid token and the right role", async () => {
  const expired = token(studentId, "student", { expiresIn: -1 });
  for (const auth of [undefined, "invalid", expired, token("bad", "student"), token(studentId, "unexpected")]) {
    assert.equal((await place(auth ?? "")).status, 401);
  }
  for (const auth of [owner, admin]) assert.equal((await place(auth)).status, 403);
  for (const [path, auth] of [["/", student], ["/", owner], ["/me", owner], ["/outlet", student], ["/outlet", admin]]) {
    assert.equal((await request(path, { auth })).status, 403);
  }
  const { data } = await place();
  assert.equal((await setStatus(data.order._id, "accepted", student)).status, 403);
  assert.equal((await setStatus(data.order._id, "accepted", admin)).status, 403);
  assert.equal((await cancel(data.order._id, owner)).status, 403);
});

test("orders use menu prices, reject client prices and hide internal fields", async () => {
  const { status, data } = await place(student, { vendorId: outletId, items: [
    { menuItemId: sandwichId, quantity: 2 }, { menuItemId: teaId, quantity: 3 },
  ] });
  assert.equal(status, 201);
  const { order } = data;
  assert.equal(order.totalPrice, 100.85);
  assert.equal(order.currency, "INR");
  assert.equal(order.status, "pending");
  assert.equal(order.user, studentId);
  assert.equal(order.vendor, outletId);
  assert.equal(order.outletName, "Campus Cafe");
  assert.deepEqual(order.items, [
    { menuItemId: sandwichId, name: "Sandwich", quantity: 2, price: 49.99 },
    { menuItemId: teaId, name: "Tea", quantity: 3, price: 0.29 },
  ]);
  for (const field of ["totalPaise", "__v"]) assert.equal(field in order, false);
  assert.equal((await Order.findById(order._id)).totalPaise, 10085);

  const item = { menuItemId: sandwichId, quantity: 1 };
  for (const body of [{}, { vendorId: outletId }, { vendorId: outletId, items: [] }, { vendorId: "bad", items: [item] },
    { vendorId: outletId, items: [{ ...item, price: 1 }] }, { vendorId: outletId, items: [item], totalPrice: 1 },
    { vendorId: outletId, items: [{ ...item, quantity: 0 }] }, { vendorId: outletId, items: [{ ...item, quantity: 1.5 }] },
    { vendorId: outletId, items: [item, item] }, { vendorId: outletId, items: [{ quantity: 1 }] }]) {
    const rejected = await place(student, body);
    assert.equal(rejected.status, 400);
    assert.ok(rejected.data.errors.length);
  }
  assert.equal(await Order.countDocuments(), 1);
});

test("orders need an open outlet with available items of its own", async () => {
  const order = (vendorId, menuItemId, quantity = 1) => place(student, { vendorId, items: [{ menuItemId, quantity }] });
  assert.equal((await order(id(), sandwichId)).status, 404);
  assert.equal((await order(closedOutletId, sandwichId)).status, 409);
  assert.equal((await order(outletId, id())).status, 404);
  assert.equal((await order(outletId, otherItemId)).status, 400);
  assert.equal((await order(outletId, sandwichId, Number.MAX_SAFE_INTEGER)).status, 400);
  const soldOut = await order(outletId, soldOutId);
  assert.equal(soldOut.status, 409);
  assert.match(soldOut.data.message, /Cake/);
  for (const mode of ["failure", "invalid"]) {
    upstreamMode = mode;
    const result = await order(outletId, sandwichId);
    assert.equal(result.status, 503);
    assert.doesNotMatch(result.data.message, /private/);
  }
  assert.equal(await Order.countDocuments(), 0);
  assert.equal(leakedCookie, undefined);
  assert.equal(cachedLookup, undefined);
});

test("simultaneous orders get unique order numbers and per-outlet daily numbers", async () => {
  const today = "2026-12-27", beforeMidnight = new Date("2026-12-26T18:29:59Z"), midnight = new Date("2026-12-26T18:30:00Z");
  assert.equal(indiaDate(beforeMidnight), "2026-12-26");
  assert.equal(indiaDate(midnight), today);

  await mongoose.connection.collection("counters").deleteMany({});
  const other = { vendorId: otherOutletId, items: [{ menuItemId: otherItemId, quantity: 1 }] };
  const results = await Promise.all([
    ...Array.from({ length: 12 }, () => place()), ...Array.from({ length: 5 }, () => place(otherStudent, other)),
  ]);
  assert.ok(results.every((result) => result.status === 201));
  const orders = results.map((result) => result.data.order);
  const daily = (vendor) => orders.filter((order) => order.vendor === vendor)
    .map((order) => order.dailyNumber).sort((a, b) => a - b);
  assert.equal(new Set(orders.map((order) => order.orderNumber)).size, 17);
  assert.deepEqual(daily(outletId), Array.from({ length: 12 }, (_, index) => index + 1));
  assert.deepEqual(daily(otherOutletId), [1, 2, 3, 4, 5]);
});

test("orders are visible only to their student, outlet and admins", async () => {
  const mine = await pay((await place()).data.order);
  const theirs = await pay((await place(otherStudent, { vendorId: otherOutletId, items: [{ menuItemId: otherItemId, quantity: 1 }] })).data.order);
  for (const [auth, status] of [[student, 200], [owner, 200], [admin, 200], [otherStudent, 404], [otherOwner, 404],
    [token(id(), "vendor"), 404]]) {
    assert.equal((await request("/" + mine._id, { auth })).status, status);
  }
  assert.equal((await request("/invalid", { auth: student })).status, 400);
  const ids = async (path, auth) => (await request(path, { auth })).data.orders.map((order) => order._id);
  assert.deepEqual(await ids("/me", student), [mine._id]);
  assert.deepEqual(await ids("/outlet", otherOwner), [theirs._id]);
  assert.deepEqual(await ids("/", admin), [theirs._id, mine._id]);

  const page = (await request("/?offset=1&limit=1", { auth: admin })).data;
  assert.deepEqual([page.total, page.offset, page.limit, page.count, page.orders[0]._id], [2, 1, 1, 1, mine._id]);
  for (const query of ["limit=0", "limit=51", "offset=-1", "limit=1.5", "other=1"]) {
    assert.equal((await request("/me?" + query, { auth: student })).status, 400);
  }
});

test("only the owning outlet moves orders through allowed statuses", async () => {
  const { _id } = (await place()).data.order;
  for (const status of ["accepted", "cancelled"]) assert.equal((await setStatus(_id, status)).status, 404);
  await pay((await request("/" + _id, { auth: student })).data.order);
  assert.equal((await setStatus(_id, "accepted", otherOwner)).status, 404);
  assert.equal((await setStatus(_id, "completed")).status, 409);
  for (const status of ["pending", "confirmed", "unknown"]) assert.equal((await setStatus(_id, status)).status, 400);
  assert.equal((await setStatus(_id, "accepted")).data.order.status, "accepted");
  assert.equal((await setStatus(_id, "accepted")).status, 409);
  assert.equal((await setStatus(_id, "completed")).data.order.status, "completed");
  assert.equal((await setStatus(_id, "cancelled")).status, 409);
  const confirm = await fetch(baseUrl + "/confirm/" + _id, { method: "PATCH", headers: { Cookie: "token=" + student } });
  assert.equal(confirm.status, 404);
});

test("students cancel only before acceptance", async () => {
  const pending = (await place()).data.order._id, accepted = (await pay((await place()).data.order))._id;
  assert.equal((await cancel(pending, otherStudent)).status, 404);
  assert.equal((await cancel(pending)).data.order.status, "cancelled");
  assert.equal((await setStatus(pending, "accepted")).status, 404);
  await setStatus(accepted, "accepted");
  assert.equal((await cancel(accepted)).status, 409);
  assert.equal((await setStatus(accepted, "cancelled")).status, 200);
});

test("simultaneous accept and cancel leave exactly one winner", async () => {
  for (let round = 0; round < 10; round += 1) {
    const { _id } = await pay((await place()).data.order);
    const [accepted, cancelled] = await Promise.all([setStatus(_id, "accepted"), cancel(_id)]);
    assert.deepEqual([accepted.status, cancelled.status].sort(), [200, 409]);
    assert.equal((await Order.findById(_id)).status, accepted.status === 200 ? "accepted" : "cancelled");
  }
});

test("repeated checkouts return the original order and create nothing new", async () => {
  const body = { idempotencyKey: randomUUID(), vendorId: outletId, items: [
    { menuItemId: sandwichId, quantity: 1 }, { menuItemId: teaId, quantity: 2 }] };
  const results = await Promise.all(Array.from({ length: 20 }, () => place(student, body)));
  assert.deepEqual([...new Set(results.map((result) => result.status))].sort(), [200, 201]);
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(new Set(results.map((result) => result.data.order._id)).size, 1);
  assert.equal("idempotencyKey" in results[0].data.order, false);
  assert.equal((await Order.findOne().select("+pendingEvents")).pendingEvents.length, 1);

  upstreamMode = "failure";
  const retry = { ...body, idempotencyKey: body.idempotencyKey.toUpperCase(), items: [...body.items].reverse() };
  assert.equal((await place(student, retry)).status, 200);
  upstreamMode = undefined;
  assert.equal((await place(student, { ...body, items: body.items.slice(1) })).status, 409);
  assert.equal(await Order.countDocuments(), 1);

  assert.equal((await place(otherStudent, body)).status, 201);
  for (const idempotencyKey of [undefined, "", "not-a-uuid", 5]) {
    assert.equal((await place(student, { ...body, idempotencyKey })).status, 400);
  }
});

test("a checkout refused by the outlet can be retried with the same key", async () => {
  const body = { idempotencyKey: randomUUID(), vendorId: closedOutletId, items: [{ menuItemId: sandwichId, quantity: 1 }] };
  assert.equal((await place(student, body)).status, 409);
  assert.equal((await place(student, { ...body, vendorId: outletId })).status, 201);
});

test("orders without a key from before this rule do not conflict", async () => {
  const first = (await place()).data.order._id, second = (await place()).data.order._id;
  await Order.collection.updateMany({}, { $unset: { idempotencyKey: "" } });
  assert.equal(await Order.countDocuments({ _id: { $in: [first, second] }, idempotencyKey: { $exists: false } }), 2);
});

test("outlets see an order only once it is paid", async () => {
  const { order } = (await place()).data;
  assert.ok(new Date(order.paymentDueAt) > new Date());
  assert.equal((await request("/" + order._id, { auth: owner })).status, 404);
  assert.equal((await request("/outlet", { auth: owner })).data.total, 0);
  await pay(order);
  const paid = (await request("/" + order._id, { auth: owner })).data.order;
  assert.equal(paid.status, "confirmed");
  assert.equal("paymentDueAt" in paid, false);
  assert.equal((await request("/outlet", { auth: owner })).data.total, 1);
  await cancel(order._id);
  assert.equal((await request("/outlet", { auth: owner })).data.orders[0].status, "cancelled");
  const unpaid = (await place()).data.order;
  await cancel(unpaid._id);
  assert.equal((await request("/outlet", { auth: owner })).data.total, 1);
});

test("free orders need no payment and very small ones are refused", async () => {
  const tea = menu.find(({ _id }) => _id === teaId);
  assert.equal((await place(student, { vendorId: outletId, items: [{ menuItemId: teaId, quantity: 1 }] })).status, 400);
  tea.price = 0;
  const { data } = await place(student, { vendorId: outletId, items: [{ menuItemId: teaId, quantity: 1 }] });
  tea.price = 0.29;
  assert.equal(data.order.status, "confirmed");
  assert.equal((await setStatus(data.order._id, "accepted")).status, 200);
});
