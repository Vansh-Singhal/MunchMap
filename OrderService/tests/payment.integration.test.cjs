const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { handleEvent } = require("../dist/controllers/eventController");
const { expireUnpaidOrders } = require("../dist/utils/orderExpiry");
const Order = require("../dist/models/Order").default;

const id = () => new mongoose.Types.ObjectId().toString();
let mongo, orderNumber = 0;
const create = async (fields = {}, ageMinutes = 0) => {
  orderNumber += 1;
  const order = await Order.create({ orderNumber, dailyNumber: orderNumber, orderDate: "2026-12-27", user: id(), vendor: id(),
    items: [{ menuItemId: id(), name: "Tea", pricePaise: 1000, quantity: 1 }], totalPaise: 1000, ...fields });
  await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: new Date(Date.now() - ageMinutes * 60000) } });
  return order.id;
};
const paid = (orderId, amountPaise = 1000) => ({ type: "payment.succeeded", orderId, amountPaise });
const state = async (orderId) => {
  const order = await Order.findById(orderId).select("+pendingEvents");
  return [order.status, order.pendingEvents.map(({ type }) => type)];
};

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

test("a repeated payment event confirms an order once", async () => {
  const orderId = await create();
  await Promise.all(Array.from({ length: 5 }, () => handleEvent(paid(orderId))));
  await handleEvent(paid(orderId));
  assert.deepEqual(await state(orderId), ["confirmed", ["confirmed"]]);
  await Order.updateOne({ _id: orderId }, { $set: { status: "cancelled" } });
  await handleEvent(paid(orderId));
  assert.deepEqual(await state(orderId), ["cancelled", ["confirmed"]]);
});

test("payments for cancelled orders or wrong amounts are rejected", async () => {
  const cancelled = await create({ status: "cancelled" }), wrong = await create();
  await handleEvent(paid(cancelled));
  assert.deepEqual(await state(cancelled), ["cancelled", ["payment_rejected"]]);
  await handleEvent(paid(wrong, 999));
  assert.deepEqual(await state(wrong), ["pending", ["payment_rejected"]]);
  await assert.rejects(handleEvent(paid(id())), /not found/);
});

test("only unpaid orders past their time expire", async () => {
  const [late, recent, confirmed] = [await create({}, 21), await create({}, 19), await create({ status: "confirmed" }, 60)];
  await Promise.all([expireUnpaidOrders(), expireUnpaidOrders()]);
  assert.deepEqual(await state(late), ["cancelled", ["cancelled"]]);
  assert.equal((await Order.findById(late).select("+pendingEvents")).pendingEvents[0].cancelledBy, "system");
  assert.deepEqual([(await state(recent))[0], (await state(confirmed))[0]], ["pending", "confirmed"]);
});

test("paying and expiring at the same moment leave one result", async () => {
  for (let round = 0; round < 10; round += 1) {
    const orderId = await create({}, 21);
    await Promise.all([handleEvent(paid(orderId)), expireUnpaidOrders()]);
    const [status, events] = await state(orderId);
    assert.deepEqual(events, status === "confirmed" ? ["confirmed"] : ["cancelled", "payment_rejected"]);
  }
});
