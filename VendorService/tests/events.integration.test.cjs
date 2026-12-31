const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { ZodError } = require("zod");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");
const redis = require("../dist/config/redis");
const { createApp } = require("../dist/index");
const { handleUserDeleted } = require("../dist/controllers/eventController");
const Vendor = require("../dist/models/Vendor").default;
const { dispatchOutletEvents } = require("../dist/utils/outletEvents");

process.env.JWT_KEY = "vendor-events-test-key";
const ownerId = new mongoose.Types.ObjectId().toString();
let mongo, server, baseUrl, outlet, sent, revokedBefore, enabled;
const token = (at = Date.now(), role = "vendor") => jwt.sign({ id: ownerId, role, at }, process.env.JWT_KEY);
const request = async (path, { method = "GET", auth, body } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...(auth ? { Cookie: `token=${auth}` } : {}) } });
  return { status: response.status, data: await response.json() };
};
const deletion = (role = "vendor") => ({ eventId: "1", type: "user.deleted", userId: ownerId, role });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Vendor.init();
  rabbitmq.isRabbitMqEnabled = () => enabled;
  rabbitmq.publishEvent = async (routingKey, _id, body) => { sent.push([routingKey, String(body.vendorId)]); };
  redis.getRedis = () => ({ set: async () => "OK",
    get: async (key) => key === `login:revoked:${ownerId}` ? revokedBefore : null });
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
  await Vendor.deleteMany({});
  outlet = await Vendor.create({ user: ownerId, outletName: "Cafe", location: "A", isActive: true, isOpen: true, approval: "approved" });
  sent = [];
  revokedBefore = null;
  enabled = true;
});

test("deleting a vendor's account closes the outlet once and for good", async () => {
  await handleUserDeleted(deletion());
  await handleUserDeleted(deletion());
  await dispatchOutletEvents();
  assert.deepEqual(sent, [["outlet.removed", outlet.id]]);
  assert.equal((await request("/" + outlet.id)).status, 404);
  assert.equal((await request(`/${outlet.id}/activate`, { method: "PATCH", auth: token() })).status, 404);
  await assert.rejects(handleUserDeleted({ type: "user.deleted" }), ZodError);
});

test("deleting an account that became an admin closes its outlet, and others change nothing", async () => {
  await handleUserDeleted({ ...deletion("student"), userId: new mongoose.Types.ObjectId().toString() });
  assert.equal((await Vendor.findById(outlet._id)).isActive, true);
  await handleUserDeleted(deletion("admin"));
  assert.equal((await Vendor.findById(outlet._id)).isActive, false);
});

test("outlet changes are announced and stay stored while events cannot be sent", async () => {
  enabled = false;
  const changed = await request(`/${outlet.id}/status`, { method: "PATCH", auth: token(), body: { isOpen: false } });
  assert.equal(changed.status, 200);
  assert.equal("pendingEvents" in changed.data.vendor, false);
  assert.deepEqual(sent, []);
  enabled = true;
  await dispatchOutletEvents();
  assert.deepEqual(sent, [["outlet.updated", outlet.id]]);
});

test("logins from before a revocation are refused, newer ones work", async () => {
  const old = token(Date.now() - 1000);
  assert.equal((await request("/me", { auth: old })).status, 200);
  revokedBefore = String(Date.now() - 500);
  assert.equal((await request("/me", { auth: old })).status, 401);
  assert.equal((await request("/me", { auth: jwt.sign({ id: ownerId, role: "vendor", iat: 1 }, process.env.JWT_KEY) })).status, 401);
  assert.equal((await request("/me", { auth: token() })).status, 200);
});

test("public pages stay open to an ended login, without its access", async () => {
  await Vendor.updateOne({ _id: outlet._id }, { isActive: false });
  const old = token(Date.now() - 1000), path = `/user/${ownerId}`;
  assert.equal((await request(path, { auth: old })).status, 200);
  revokedBefore = String(Date.now() - 500);
  assert.equal((await request("/", { auth: old })).status, 200);
  assert.equal((await request(path, { auth: old })).status, 404);
});

test("only the notification service can look up an outlet's owner", async () => {
  const get = async (key) => {
    const response = await fetch(`${baseUrl}/internal/${outlet.id}/owner`, { headers: key ? { "X-Service-Key": key } : {} });
    return { status: response.status, data: await response.json() };
  };
  delete process.env.NOTIFICATION_SERVICE_KEY;
  assert.equal((await get("undefined")).status, 403);
  process.env.NOTIFICATION_SERVICE_KEY = "internal-key";
  for (const key of [undefined, "wrong"]) assert.equal((await get(key)).status, 403);
  assert.equal((await get("internal-key")).data.owner, ownerId);
  await handleUserDeleted(deletion());
  assert.equal((await get("internal-key")).status, 404);
});
