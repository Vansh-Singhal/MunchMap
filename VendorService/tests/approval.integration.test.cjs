const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");
const { createApp } = require("../dist/index");
const Vendor = require("../dist/models/Vendor").default;
const { checkSecrets } = require("../dist/utils/config");
const { approveExistingOutlets } = require("../dist/utils/existingOutlets");
const { dispatchOutletEvents } = require("../dist/utils/outletEvents");

process.env.JWT_KEY = "vendor-approval-test-key";
const id = () => new mongoose.Types.ObjectId().toString();
const ownerId = id();
let mongo, server, baseUrl, outlet, sent;
const login = (role, account = id(), key = process.env.JWT_KEY) => jwt.sign({ id: account, role }, key);
const owner = login("vendor", ownerId), admin = login("admin");
const request = async (path, { method = "GET", auth = admin, body, headers } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...headers, ...(auth ? { Cookie: `token=${auth}` } : {}) } });
  return { status: response.status, headers: response.headers, data: await response.json() };
};
const decide = (approval, auth, headers) => request(`/${outlet.id}/approval`, { method: "PATCH", body: { approval }, auth, headers });
const activate = () => request(`/${outlet.id}/activate`, { method: "PATCH", auth: owner });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Vendor.init();
  rabbitmq.isRabbitMqEnabled = () => true;
  rabbitmq.publishEvent = async (type, _id, _body, requestId) => { sent.push([type, requestId]); };
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/vendor`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await dispatchOutletEvents();
  await Vendor.deleteMany({});
  outlet = await Vendor.create({ user: ownerId, outletName: "Cafe", location: "A" });
  sent = [];
});

test("an outlet goes live only after an admin approved it", async () => {
  assert.deepEqual([(await activate()).status, (await activate()).data.message], [409, "An admin has to approve this outlet first"]);
  for (const [auth, status] of [[null, 401], [owner, 403], [login("student"), 403]]) {
    assert.equal((await decide("approved", auth)).status, status);
  }
  for (const approval of ["pending", "maybe"]) assert.equal((await decide(approval)).status, 400);
  assert.equal((await request(`/${outlet.id}`, { method: "PUT", auth: owner, body: { approval: "approved" } })).status, 400);
  assert.equal((await decide("approved")).data.vendor.approval, "approved");
  assert.equal((await decide("approved")).status, 200);
  await dispatchOutletEvents();
  assert.deepEqual(sent.map(([type]) => type), ["outlet.approved"]);
  assert.equal((await activate()).status, 200);
});

test("rejecting a live outlet takes it down until it is approved again", async () => {
  await decide("approved");
  await activate();
  await Vendor.updateOne({ _id: outlet._id }, { isOpen: true });
  const { vendor } = (await decide("rejected")).data;
  assert.deepEqual([vendor.isActive, vendor.isOpen, vendor.approval], [false, false, "rejected"]);
  assert.equal((await request("/" + outlet.id, { auth: null })).status, 404);
  assert.equal((await activate()).status, 409);
  await Vendor.updateOne({ _id: outlet._id }, { ownerDeleted: true });
  assert.equal((await decide("approved")).status, 404);
  assert.equal((await request("/?approval=rejected", { auth: login("admin") })).data.total, 0);
});

test("only admins can list outlets by approval", async () => {
  await Vendor.create({ user: id(), outletName: "Live", location: "B", approval: "approved", isActive: true });
  assert.deepEqual((await request("/?approval=pending")).data.vendors.map(({ outletName }) => outletName), ["Cafe"]);
  for (const auth of [null, owner]) assert.equal((await request("/?approval=pending", { auth })).status, 403);
});

test("outlets from before approval keep their state", async () => {
  await Vendor.collection.insertMany([["Live", true], ["Hidden", false]]
    .map(([outletName, isActive]) => ({ user: new mongoose.Types.ObjectId(), outletName, location: "B", isActive, isOpen: false })));
  await Vendor.updateOne({ _id: outlet._id }, { approval: "rejected" });
  await approveExistingOutlets();
  await approveExistingOutlets();
  const outlets = await Vendor.find().sort({ outletName: 1 });
  assert.deepEqual(outlets.map(({ outletName, approval }) => [outletName, approval]),
    [["Cafe", "rejected"], ["Hidden", "pending"], ["Live", "approved"]]);
});

test("one request ID covers the answer and the event it causes", async () => {
  const requestId = "request-id-12345";
  const response = await decide("approved", admin, { "X-Request-Id": requestId });
  assert.equal(response.headers.get("x-request-id"), requestId);
  await dispatchOutletEvents();
  assert.deepEqual(sent, [["outlet.approved", requestId]]);
  const unsafe = (await decide("approved", admin, { "X-Request-Id": "bad id; x" })).headers.get("x-request-id");
  assert.match(unsafe, /^[0-9a-f-]{36}$/);
});

test("logins stay valid while the signing key is replaced", async () => {
  const oldLogin = login("admin", id(), "the-previous-key");
  assert.equal((await decide("approved", oldLogin)).status, 401);
  process.env.JWT_PREVIOUS_KEY = "the-previous-key";
  assert.equal((await decide("approved", oldLogin)).status, 200);
  assert.equal((await decide("approved", login("admin", id(), "another-key"))).status, 401);
  delete process.env.JWT_PREVIOUS_KEY;
});

test("production refuses to start with public or short secrets", () => {
  const { JWT_KEY, REDIS_URL } = process.env;
  checkSecrets();
  process.env.NODE_ENV = "production";
  assert.throws(checkSecrets, /32 characters/);
  process.env.JWT_KEY = "k".repeat(32);
  checkSecrets();
  process.env.REDIS_URL = "redis://:munchmap-local@redis:6379";
  assert.throws(checkSecrets, /REDIS_URL still has/);
  delete process.env.NODE_ENV;
  process.env.JWT_KEY = JWT_KEY;
  if (REDIS_URL) process.env.REDIS_URL = REDIS_URL; else delete process.env.REDIS_URL;
});
