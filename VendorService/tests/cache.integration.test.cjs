const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const redisModule = require("../dist/config/redis");

const store = new Map();
let failing = false;
const answer = async (work) => {
  if (failing) throw new Error("Redis unavailable");
  return work();
};
const fakeRedis = {
  get: (key) => answer(() => store.get(key) ?? null),
  set: (key, value, options = {}) => answer(() => {
    if (options.NX && store.has(key)) return null;
    store.set(key, value);
    return "OK";
  }),
};
redisModule.getRedis = () => fakeRedis;
let reads = 0;
mongoose.set("debug", (_collection, method) => { if (method.startsWith("find") || method.startsWith("count")) reads += 1; });
const readsDuring = async (work) => {
  const before = reads;
  const result = await work();
  return { result, reads: reads - before };
};

const { createApp } = require("../dist/index");
const Vendor = require("../dist/models/Vendor").default;
const { readPublic, clearPublic } = require("../dist/utils/publicCache");

process.env.JWT_KEY = "vendor-cache-test-key";
let mongo, server, baseUrl, outlet;
const ownerId = new mongoose.Types.ObjectId();
const token = (role) => jwt.sign({ id: ownerId, role }, process.env.JWT_KEY);
const request = async (path, { auth, headers, method = "GET", body } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...headers, ...(auth ? { Cookie: `token=${token(auth)}` } : {}) } });
  return { status: response.status, data: await response.json() };
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Vendor.init();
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
  store.clear();
  failing = false;
  await Vendor.deleteMany({});
  outlet = await Vendor.create({ user: ownerId, outletName: "Cafe", location: "Block A", isActive: true, isOpen: true, approval: "approved" });
});

test("repeated public requests are answered without the database", async () => {
  for (const path of ["/" + outlet.id, "/?limit=5"]) {
    const first = await request(path);
    const second = await readsDuring(() => request(path));
    assert.equal(second.reads, 0);
    assert.deepEqual(second.result, first);
  }
  assert.doesNotMatch([...store.values()].join(), new RegExp(ownerId.toString()));
  assert.ok((await readsDuring(() => request("/?limit=6"))).reads > 0);
});

test("changes are visible on the next request", async () => {
  const seen = async () => [(await request("/" + outlet.id)).data.vendor, (await request("/")).data.vendors[0]];
  await seen();
  await request("/" + outlet.id, { method: "PUT", auth: "vendor", body: { outletName: "Renamed" } });
  assert.deepEqual((await seen()).map((vendor) => vendor.outletName), ["Renamed", "Renamed"]);
  await request(`/${outlet.id}/status`, { method: "PATCH", auth: "vendor", body: { isOpen: false } });
  assert.deepEqual((await seen()).map((vendor) => vendor.isOpen), [false, false]);
  await request(`/${outlet.id}/deactivate`, { method: "PATCH", auth: "vendor" });
  assert.equal((await request("/" + outlet.id)).status, 404);
  assert.equal((await request("/")).data.total, 0);
  await request(`/${outlet.id}/activate`, { method: "PATCH", auth: "vendor" });
  assert.equal((await request("/" + outlet.id)).status, 200);
});

test("live requests skip the cache, and admin views never enter it", async () => {
  await request("/" + outlet.id);
  await Vendor.updateOne({ _id: outlet._id }, { isOpen: false });
  assert.equal((await request("/" + outlet.id)).data.vendor.isOpen, true);
  assert.equal((await request("/" + outlet.id, { headers: { "Cache-Control": "no-cache" } })).data.vendor.isOpen, false);
  await Vendor.updateOne({ _id: outlet._id }, { isActive: false });
  store.clear();
  assert.equal((await request("/" + outlet.id, { auth: "admin" })).status, 200);
  assert.equal((await request("/", { auth: "admin" })).data.total, 1);
  assert.equal(store.size, 0);
  assert.equal((await request("/" + outlet.id)).status, 404);
  assert.equal((await request("/")).data.total, 0);
});

test("a page read before a change and stored after it is never served", async () => {
  let finish;
  const slow = readPublic("outlets", "race", false, () => new Promise((resolve) => { finish = resolve; }));
  while (!finish) await new Promise((resolve) => setImmediate(resolve));
  await clearPublic("outlets");
  finish("old");
  assert.equal(await slow, "old");
  assert.equal(await readPublic("outlets", "race", false, async () => "new"), "new");
  for (const key of store.keys()) if (key.includes(":version:")) store.delete(key);
  assert.equal(await readPublic("outlets", "race", false, async () => "newest"), "newest");
});

test("simultaneous requests for an uncached page read the database once", async () => {
  const { reads: count } = await readsDuring(() => Promise.all(Array.from({ length: 30 }, () => request("/" + outlet.id))));
  assert.equal(count, 1);
});

test("requests and changes keep working when Redis fails", async () => {
  failing = true;
  assert.equal((await request("/" + outlet.id)).status, 200);
  assert.equal((await request("/")).status, 200);
  const changed = await request("/" + outlet.id, { method: "PUT", auth: "vendor", body: { outletName: "Offline" } });
  assert.equal(changed.status, 200);
  assert.equal((await request("/" + outlet.id)).data.vendor.outletName, "Offline");
});
