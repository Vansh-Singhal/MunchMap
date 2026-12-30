const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../dist/index");
const Vendor = require("../dist/models/Vendor").default;

process.env.JWT_KEY = "vendor-batch-test-key";
const id = () => new mongoose.Types.ObjectId().toString();
const ownerId = id();
let mongo, server, baseUrl, active, inactive;
const get = async (path, account, role) => {
  const headers = role ? { Cookie: `token=${jwt.sign({ id: account, role }, process.env.JWT_KEY)}` } : {};
  const response = await fetch(baseUrl + path, { headers });
  return { status: response.status, data: await response.json() };
};
const names = ({ data }) => data.vendors.map((vendor) => vendor.outletName).sort();

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  active = await Vendor.create({ user: id(), outletName: "Active", location: "A", isActive: true });
  inactive = await Vendor.create({ user: ownerId, outletName: "Inactive", location: "B" });
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/vendor`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

test("a batch returns visible outlets once and omits the rest", async () => {
  const path = `/batch?ids=${[active.id, inactive.id, id(), active.id.toUpperCase()].join(",")}`;
  const result = await get(path);
  assert.deepEqual(names(result), ["Active"]);
  assert.equal("user" in result.data.vendors[0], false);
  assert.deepEqual(names(await get(path, id(), "admin")), ["Active", "Inactive"]);
  assert.deepEqual(names(await get(path, ownerId, "vendor")), ["Active"]);
});

test("a batch accepts at most 50 valid outlet IDs", async () => {
  const many = (count) => `/batch?ids=${Array.from({ length: count }, id).join(",")}`;
  assert.equal((await get(many(50))).status, 200);
  for (const path of [many(51), "/batch", "/batch?ids=", "/batch?ids=bad", `/batch?ids=${id()}&other=1`]) {
    assert.equal((await get(path)).status, 400);
  }
});

test("owners can find their own inactive outlet by account, others cannot", async () => {
  const path = "/user/" + ownerId;
  assert.equal((await get(path, ownerId, "vendor")).status, 200);
  assert.equal((await get(path, id(), "vendor")).status, 404);
  assert.equal((await get(path, ownerId, "student")).status, 404);
  assert.equal((await get(path)).status, 404);
});
