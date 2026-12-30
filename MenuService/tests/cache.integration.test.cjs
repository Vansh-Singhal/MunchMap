const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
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
const Menu = require("../dist/models/Menu").default;

process.env.JWT_KEY = "menu-cache-test-key";
const outletId = new mongoose.Types.ObjectId().toString();
const auth = jwt.sign({ id: new mongoose.Types.ObjectId(), role: "vendor" }, process.env.JWT_KEY);
let mongo, server, vendors, baseUrl, item, outletActive, lookups;
const request = async (path, { method = "GET", body, live } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { Cookie: `token=${auth}` }),
      ...(live ? { "Cache-Control": "no-cache" } : {}) } });
  return { status: response.status, data: await response.json() };
};
const menuPath = "/vendor/" + outletId;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Menu.init();
  vendors = http.createServer((req, res) => {
    lookups.push(req.headers["cache-control"]);
    res.writeHead(outletActive ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: outletActive, vendor: { _id: outletId, isActive: true } }));
  }).listen(0, "127.0.0.1");
  await once(vendors, "listening");
  process.env.VENDOR_SERVICE_URL = `http://127.0.0.1:${vendors.address().port}/api/vendor`;
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/menu`;
});
after(async () => {
  await Promise.all([server, vendors].map((value) => new Promise((resolve) => value.close(resolve))));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  store.clear();
  failing = false;
  outletActive = true;
  lookups = [];
  await Menu.deleteMany({});
  item = await Menu.create({ vendor: outletId, name: "Tea", pricePaise: 1000, isListed: true });
});

test("menus and items are answered without the database and hide internal fields", async () => {
  for (const path of [menuPath, "/" + item.id]) {
    const first = await request(path);
    assert.equal(first.status, 200);
    const second = await readsDuring(() => request(path));
    assert.equal(second.reads, 0);
    assert.deepEqual(second.result, first);
  }
  assert.doesNotMatch([...store.values()].join(), /pricePaise|__v/);
});

test("price, listing and availability changes show on the next request", async () => {
  const seen = async () => [(await request(menuPath)).data.menuItems[0], (await request("/" + item.id)).data.menu];
  await seen();
  await request("/" + item.id, { method: "PATCH", body: { price: 25.5 } });
  assert.deepEqual((await seen()).map(({ price }) => price), [25.5, 25.5]);
  await request(`/${item.id}/availability`, { method: "PATCH", body: { isAvailable: false } });
  assert.deepEqual((await seen()).map(({ isAvailable }) => isAvailable), [false, false]);
  await request(`/${item.id}/listing`, { method: "PATCH", body: { isListed: false } });
  assert.equal((await request(menuPath)).data.total, 0);
  assert.equal((await request("/" + item.id)).status, 404);
});

test("a deactivated outlet hides its cached menu", async () => {
  await request(menuPath);
  await request("/" + item.id);
  outletActive = false;
  assert.equal((await request(menuPath)).status, 404);
  assert.equal((await request("/" + item.id)).status, 404);
});

test("a live request returns the new price while an old copy exists, and asks for a live outlet", async () => {
  await request("/" + item.id);
  await Menu.updateOne({ _id: item._id }, { pricePaise: 9900 });
  assert.equal((await request("/" + item.id)).data.menu.price, 10);
  lookups = [];
  assert.equal((await request("/" + item.id, { live: true })).data.menu.price, 99);
  assert.deepEqual(lookups, ["no-cache"]);
});

test("menus and changes keep working when Redis fails", async () => {
  failing = true;
  assert.equal((await request(menuPath)).status, 200);
  assert.equal((await request("/" + item.id, { method: "PATCH", body: { price: 7 } })).status, 200);
  assert.equal((await request("/" + item.id)).data.menu.price, 7);
});
