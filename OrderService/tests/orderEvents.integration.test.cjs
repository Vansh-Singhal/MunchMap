const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");
const Order = require("../dist/models/Order").default;
const { dispatchOrderEvents, orderEvent } = require("../dist/utils/orderEvents");

let mongo, sent, publish, orderNumber = 0;
const pending = async (order) => (await Order.findById(order._id).select("+pendingEvents")).pendingEvents;
const createOrder = (...statuses) => {
  orderNumber += 1;
  return Order.create({
    orderNumber, dailyNumber: orderNumber, orderDate: "2026-12-27",
    user: new mongoose.Types.ObjectId(), vendor: new mongoose.Types.ObjectId(),
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", pricePaise: 1000, quantity: 1 }],
    totalPaise: 1000, pendingEvents: statuses.map(orderEvent),
  });
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Order.init();
  rabbitmq.isRabbitMqEnabled = () => true;
  rabbitmq.publishEvent = (...args) => publish(...args);
});
after(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});
beforeEach(async () => {
  await Order.deleteMany({});
  sent = [];
  publish = async (routingKey, messageId, body) => { sent.push({ routingKey, messageId, body }); };
});

test("events are sent in order, once, and never exposed by the API", async () => {
  const order = await createOrder("pending", "accepted");
  assert.equal("pendingEvents" in order.toJSON(), false);
  const { updatedAt } = await Order.findById(order._id);
  await dispatchOrderEvents();
  await dispatchOrderEvents();
  assert.deepEqual(sent.map((event) => event.routingKey), ["order.created", "order.accepted"]);
  assert.equal(sent[0].messageId, sent[0].body.eventId);
  assert.equal(String(sent[0].body.orderId), order.id);
  assert.equal(String(sent[0].body.vendorId), String(order.vendor));
  assert.equal((await pending(order)).length, 0);
  assert.deepEqual((await Order.findById(order._id)).updatedAt, updatedAt);
});

test("events that cannot be sent stay stored and are retried with the same id", async () => {
  const order = await createOrder("pending", "accepted");
  const [first, second] = (await pending(order)).map((event) => event.eventId);
  const deliver = publish;
  publish = async (routingKey, ...rest) => {
    if (routingKey === "order.accepted") throw new Error("broker unavailable");
    return deliver(routingKey, ...rest);
  };
  await dispatchOrderEvents();
  assert.deepEqual((await pending(order)).map((event) => event.eventId), [second]);
  publish = deliver;
  await dispatchOrderEvents();
  assert.deepEqual(sent.map((event) => event.messageId), [first, second]);
  assert.equal((await pending(order)).length, 0);
});

test("simultaneous dispatches do not send duplicates", async () => {
  await Promise.all(Array.from({ length: 5 }, () => createOrder("pending")));
  await Promise.all(Array.from({ length: 4 }, () => dispatchOrderEvents()));
  assert.equal(sent.length, 5);
  assert.equal(new Set(sent.map((event) => event.messageId)).size, 5);
});
