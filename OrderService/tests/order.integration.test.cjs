const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../dist/index");
const Order = require("../dist/models/Order").default;

process.env.JWT_KEY = "order-integration-test-key";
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
  { _id: outletId, user: ownerId, isActive: true, isOpen: true },
  { _id: otherOutletId, user: otherOwnerId, isActive: true, isOpen: true },
  { _id: closedOutletId, user: id(), isActive: true, isOpen: false },
];
const menu = [
  { _id: sandwichId, vendor: outletId, name: "Sandwich", price: 49.99, currency: "INR", isAvailable: true },
  { _id: teaId, vendor: outletId, name: "Tea", price: 0.29, currency: "INR", isAvailable: true },
  { _id: soldOutId, vendor: outletId, name: "Cake", price: 80, currency: "INR", isAvailable: false },
  { _id: otherItemId, vendor: otherOutletId, name: "Juice", price: 30, currency: "INR", isAvailable: true },
];

let mongo, server, upstream, baseUrl, upstreamMode, leakedCookie;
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
  request("/", { method: "POST", body, auth });
const setStatus = (orderId, status, auth = owner) =>
  request("/" + orderId + "/status", { method: "PATCH", body: { status }, auth });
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
});
