const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");
const redis = require("../dist/config/redis");
const { createApp } = require("../dist/index");
const User = require("../dist/models/User").default;
const { dispatchAccountEvents } = require("../dist/utils/accountEvents");

process.env.JWT_KEY = "account-events-test-key";
const store = new Map();
let mongo, server, baseUrl, sent, brokerDown, enabled;
const request = async (path, { method = "GET", body, auth } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...(auth ? { Cookie: `token=${auth}` } : {}) } });
  const token = response.headers.get("set-cookie")?.match(/^token=([^;]+)/)?.[1];
  return { status: response.status, token, data: await response.json() };
};
const details = { name: "Sam", email: "sam@example.com", contact: "1", password: "demo", role: "student" };
const login = async (password = "demo") =>
  (await request("/auth/login", { method: "POST", body: { email: details.email, password, role: "student" } })).token;
const raw = (id) => User.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await User.init();
  rabbitmq.isRabbitMqEnabled = () => enabled;
  rabbitmq.publishEvent = async (routingKey, messageId, body) => {
    if (brokerDown) throw new Error("broker unavailable");
    sent.push(JSON.parse(JSON.stringify({ routingKey, messageId, ...body })));
  };
  redis.getRedis = () => ({ get: async (key) => store.get(key) ?? null, set: async (key, value) => store.set(key, value) });
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await User.collection.deleteMany({});
  store.clear();
  sent = [];
  brokerDown = false;
  enabled = false;
});

test("a deleted account disappears at once and its record goes after the event is sent", async () => {
  const { _id } = (await request("/auth/register", { method: "POST", body: details })).data.user;
  const auth = await login();
  const deletedAfter = Date.now();
  assert.equal((await request("/users/me", { method: "DELETE", auth })).status, 200);
  assert.equal((await request("/users/me", { auth })).status, 401);
  assert.equal(await login(), undefined);
  assert.ok(Number(store.get(`login:revoked:${_id}`)) >= deletedAfter);
  assert.doesNotMatch(JSON.stringify(await raw(_id)), /sam@example|Sam/);
  assert.equal((await request("/auth/register", { method: "POST", body: details })).status, 201);

  enabled = true;
  brokerDown = true;
  await dispatchAccountEvents();
  assert.ok(await raw(_id));
  brokerDown = false;
  await dispatchAccountEvents();
  await dispatchAccountEvents();
  assert.equal(await raw(_id), null);
  assert.deepEqual(sent.map(({ routingKey, type, userId, role }) => [routingKey, type, userId, role]),
    [["user.deleted", "user.deleted", _id, "student"]]);
  assert.doesNotMatch(JSON.stringify(sent), /example\.com/);
});

test("a password change ends other logins and keeps the current one", async () => {
  const { _id } = (await request("/auth/register", { method: "POST", body: details })).data.user;
  const [other, current] = [await login(), await login()];
  const changed = await request("/users/me/password", { method: "PUT", auth: current,
    body: { currentPassword: "demo", newPassword: "next" } });
  assert.equal(changed.status, 200);
  for (const auth of [other, current]) assert.equal((await request("/users/me", { auth })).status, 401);
  assert.equal((await request("/users/me", { auth: changed.token })).status, 200);
  assert.ok(jwt.decode(changed.token).at >= Number(store.get(`login:revoked:${_id}`)));
  enabled = true;
  await dispatchAccountEvents();
  assert.equal(sent[0].type, "user.password_changed");
  assert.ok(await raw(_id));
  assert.equal((await request("/users/me", { auth: changed.token })).status, 200);
});

test("profiles never expose internal account fields", async () => {
  await request("/auth/register", { method: "POST", body: details });
  const { data } = await request("/users/me", { auth: await login() });
  assert.deepEqual(Object.keys(data.user).sort(), ["_id", "contact", "createdAt", "email", "name", "role", "updatedAt"]);
});
