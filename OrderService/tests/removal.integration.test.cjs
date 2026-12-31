const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { ZodError } = require("zod");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { handleEvent: handleRemoval } = require("../dist/controllers/eventController");
const Order = require("../dist/models/Order").default;

const id = () => new mongoose.Types.ObjectId().toString();
const user = id(), vendor = id(), statuses = ["pending", "confirmed", "accepted", "completed", "cancelled"];
let mongo, orderNumber = 0;
const create = (owner) => Order.create(statuses.map((status) => {
  orderNumber += 1;
  return { orderNumber, dailyNumber: orderNumber, orderDate: "2026-12-27", user: id(), vendor: id(), ...owner, status,
    items: [{ menuItemId: id(), name: "Tea", pricePaise: 1000, quantity: 1 }], totalPaise: 1000 };
}));
const saved = (filter) => Order.find(filter).sort({ orderNumber: 1 }).select("+pendingEvents");

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Order.init();
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(() => Order.deleteMany({}));

test("a deleted student's unaccepted orders are cancelled once", async () => {
  await create({ user });
  await create({});
  for (let index = 0; index < 2; index += 1) await handleRemoval({ type: "user.deleted", userId: user });
  const orders = await saved({ user });
  assert.deepEqual(orders.map(({ status }) => status), ["cancelled", "cancelled", "accepted", "completed", "cancelled"]);
  assert.deepEqual(orders.map(({ pendingEvents }) => pendingEvents.map(({ cancelledBy }) => cancelledBy)),
    [["student"], ["student"], [], [], []]);
  assert.equal(await Order.countDocuments({ user: { $ne: user }, status: "cancelled" }), 1);
});

test("a removed outlet's open orders are cancelled", async () => {
  await create({ vendor });
  await handleRemoval({ type: "outlet.removed", vendorId: vendor });
  const orders = await saved({ vendor });
  assert.deepEqual(orders.map(({ status }) => status), ["cancelled", "cancelled", "cancelled", "completed", "cancelled"]);
  assert.deepEqual(orders.map(({ pendingEvents }) => pendingEvents.length), [1, 1, 1, 0, 0]);
  assert.equal(orders[2].pendingEvents[0].cancelledBy, "vendor");
});

test("malformed events are rejected", async () => {
  for (const event of [{}, { type: "user.deleted" }, { type: "outlet.updated", vendorId: vendor }]) {
    await assert.rejects(handleRemoval(event), ZodError);
  }
});
