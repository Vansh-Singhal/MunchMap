const assert = require("node:assert/strict");
const http = require("node:http");
const { test, before, after, beforeEach } = require("node:test");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");

Object.assign(process.env, { JWT_KEY: "payment-test-key", PAYMENT_PROVIDER: "sandbox" });
const { createApp } = require("../dist/index");
const { getProvider } = require("../dist/providers");
const { handleOrderClosed } = require("../dist/controllers/eventController");
const { handleWebhook, sign } = require("../dist/controllers/webhookController");
const { checkMissedPayments } = require("../dist/utils/missedPayments");
const { dispatchPaymentEvents } = require("../dist/utils/paymentEvents");
const { sendRefunds, markRefundFailed } = require("../dist/utils/refunds");
const { paySandboxOrder } = require("../dist/providers/sandbox");
const { ProviderError } = require("../dist/types/provider");
const Payment = require("../dist/models/Payment").default;

const id = () => new mongoose.Types.ObjectId().toString();
const studentId = id(), otherId = id();
const token = (account, role = "student") => jwt.sign({ id: account, role }, process.env.JWT_KEY);
let mongo, server, orderService, baseUrl, orders, sent, refund;
const request = async (path, { method = "GET", body, auth = token(studentId) } = {}) => {
  const response = await fetch(baseUrl + path, { method, ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { "Content-Type": "application/json", ...(auth ? { Cookie: `token=${auth}` } : {}) } });
  return { status: response.status, data: await response.json() };
};
const newOrder = (fields = {}) => {
  const order = { _id: id(), user: studentId, status: "pending", totalPrice: 100.85,
    paymentDueAt: new Date(Date.now() + 60000).toISOString(), ...fields };
  orders.set(order._id, order);
  return order._id;
};
const start = (orderId, auth) => request("/", { method: "POST", body: { orderId }, auth });
const pay = (orderId, auth) => request("/sandbox", { method: "POST", body: { orderId }, auth });
const saved = (orderId) => Payment.findOne({ order: orderId });
const captured = (orderId, providerPaymentId, amount = 10085) => Buffer.from(JSON.stringify({ event: "payment.captured",
  payload: { payment: { entity: { id: providerPaymentId, order_id: orderId, amount, status: "captured" } } } }));
const deliver = (body) => handleWebhook(body, sign(body, getProvider().webhookSecret));
const settle = async () => { await sendRefunds(); await sendRefunds(); await dispatchPaymentEvents(); await dispatchPaymentEvents(); };
const cancelled = (orderId) => handleOrderClosed({ type: "order.cancelled", orderId });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Payment.init();
  orderService = http.createServer((req, res) => {
    const account = jwt.verify(req.headers.cookie.replace("token=", ""), process.env.JWT_KEY).id;
    const order = orders.get(req.url.split("/").pop());
    const found = order?.user === account;
    res.writeHead(found ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: found, ...(found ? { order } : {}) }));
  }).listen(0, "127.0.0.1");
  await once(orderService, "listening");
  process.env.ORDER_SERVICE_URL = `http://127.0.0.1:${orderService.address().port}/api/orders`;
  rabbitmq.isRabbitMqEnabled = () => true;
  rabbitmq.publishEvent = async (type, _eventId, { orderId, amountPaise }) => { sent.push([type, String(orderId), amountPaise]); };
  refund = getProvider().refund;
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/payments`;
});
after(async () => {
  await Promise.all([server, orderService].map((value) => new Promise((resolve) => value.close(resolve))));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await settle();
  await Payment.deleteMany({});
  orders = new Map();
  sent = [];
  getProvider().refund = refund;
});

test("a paid order is announced once, with the amount from OrderService", async () => {
  const orderId = newOrder();
  const results = await Promise.all(Array.from({ length: 5 }, () => start(orderId)));
  assert.equal(new Set(results.map(({ data }) => data.checkout.providerOrderId)).size, 1);
  assert.equal(results[0].data.checkout.amountPaise, 10085);
  assert.equal(await Payment.countDocuments(), 1);
  assert.equal((await pay(orderId)).status, 200);
  assert.equal((await pay(orderId)).status, 409);
  assert.equal((await start(orderId)).status, 409);
  const { providerOrderId, captures } = await saved(orderId);
  await Promise.all([1, 2, 3].map(() => deliver(captured(providerOrderId, captures[0].providerPaymentId))));
  await settle();
  assert.deepEqual(sent, [["payment.succeeded", orderId, 10085]]);
  const { data } = await request("/order/" + orderId);
  assert.deepEqual([data.payment.status, data.payment.amount, data.payment.refundedAmount], ["succeeded", 100.85, 0]);
  for (const field of ["user", "captures", "providerOrderId", "pendingEvents"]) assert.equal(field in data.payment, false);
});

test("payments start only for the student's own pending orders in time", async () => {
  const orderId = newOrder();
  assert.equal((await start(orderId, null)).status, 401);
  assert.equal((await start(orderId, token(id(), "vendor"))).status, 403);
  assert.equal((await start(orderId, token(otherId))).status, 404);
  assert.equal((await start("bad")).status, 400);
  assert.equal((await request("/", { method: "POST", body: { orderId, amount: 1 } })).status, 400);
  assert.equal((await start(newOrder({ status: "cancelled" }))).status, 409);
  assert.equal((await start(newOrder({ paymentDueAt: new Date(0).toISOString() }))).status, 409);
  assert.equal(await Payment.countDocuments(), 0);
  await start(orderId);
  assert.equal((await pay(orderId, token(otherId))).status, 404);
  assert.equal((await request("/order/" + orderId, { auth: token(otherId) })).status, 404);
  assert.equal((await request("/order/" + orderId, { auth: token(id(), "admin") })).status, 200);
  assert.equal((await request("/")).status, 403);
  assert.equal((await request("/?status=created", { auth: token(id(), "admin") })).data.total, 1);
});

test("cancelling a paid order returns the full amount once", async () => {
  const orderId = newOrder();
  await start(orderId);
  await pay(orderId);
  await Promise.all([cancelled(orderId), cancelled(orderId), handleOrderClosed({ type: "order.payment_rejected", orderId })]);
  await settle();
  assert.deepEqual(sent.at(-1), ["payment.refunded", orderId, 10085]);
  assert.equal(sent.length, 2);
  const { payment } = (await request("/order/" + orderId)).data;
  assert.deepEqual([payment.status, payment.refundedAmount], ["refunded", 100.85]);
});

test("a payment that arrives after cancellation is returned and never confirms the order", async () => {
  const orderId = newOrder();
  await start(orderId);
  await cancelled(orderId);
  const { providerOrderId, amountPaise } = await saved(orderId);
  const { providerPaymentId } = await paySandboxOrder(providerOrderId, amountPaise);
  await deliver(captured(providerOrderId, providerPaymentId));
  await settle();
  assert.deepEqual(sent, [["payment.refunded", orderId, 10085]]);
});

test("a second payment for the same order is returned and the first is kept", async () => {
  const orderId = newOrder();
  await start(orderId);
  await pay(orderId);
  const { providerOrderId } = await saved(orderId);
  const extra = await paySandboxOrder(providerOrderId, 10085);
  await deliver(captured(providerOrderId, extra.providerPaymentId));
  await settle();
  assert.equal((await saved(orderId)).status, "succeeded");
  assert.deepEqual(sent.map(([type]) => type).sort(), ["payment.refunded", "payment.succeeded"]);
  await cancelled(orderId);
  await settle();
  assert.equal(sent.length, 3);
  assert.equal((await saved(orderId)).status, "refunded");
});

test("a wrong amount is set aside, and returned if the order closes", async () => {
  const orderId = newOrder();
  await start(orderId);
  const { providerOrderId } = await saved(orderId);
  const { providerPaymentId } = await paySandboxOrder(providerOrderId, 100);
  await deliver(captured(providerOrderId, providerPaymentId, 100));
  await settle();
  assert.deepEqual([(await saved(orderId)).status, sent.length], ["review", 0]);
  await cancelled(orderId);
  await settle();
  assert.deepEqual(sent, [["payment.refunded", orderId, 100]]);
});

test("a payment whose webhook never came is found later", async () => {
  const orderId = newOrder();
  await start(orderId);
  const { providerOrderId } = await saved(orderId);
  await checkMissedPayments();
  await paySandboxOrder(providerOrderId, 10085);
  await Payment.updateOne({ order: orderId }, { $set: { nextCheckAt: new Date(0) } });
  await checkMissedPayments();
  await settle();
  assert.deepEqual(sent, [["payment.succeeded", orderId, 10085]]);
  assert.equal((await saved(orderId)).nextCheckAt, undefined);
});

test("refunds are retried with the same key and flagged when impossible", async () => {
  const orderId = newOrder(), keys = [];
  await start(orderId);
  await pay(orderId);
  getProvider().refund = async (_capture, key) => { keys.push(key); throw new ProviderError("down"); };
  await cancelled(orderId);
  await settle();
  assert.equal((await saved(orderId)).refunds[0].status, "pending");
  getProvider().refund = async (_capture, key) => { keys.push(key); return "refund-1"; };
  await Payment.updateOne({ order: orderId }, { $set: { "refunds.0.nextAttemptAt": new Date(0) } });
  await settle();
  assert.deepEqual([keys.length, new Set(keys).size, (await saved(orderId)).status], [2, 1, "refunded"]);
  await markRefundFailed((await saved(orderId)).captures[0].providerPaymentId);
  assert.equal((await saved(orderId)).status, "refund_failed");
});

test("a refused refund is tried again, and flagged only after the last attempt", async () => {
  const orderId = newOrder();
  await start(orderId);
  await pay(orderId);
  getProvider().refund = async () => { throw new ProviderError("low balance", true); };
  await cancelled(orderId);
  await settle();
  assert.equal((await saved(orderId)).refunds[0].status, "pending");
  await Payment.updateOne({ order: orderId }, { $set: { "refunds.0.nextAttemptAt": new Date(0), "refunds.0.attempts": 23 } });
  await settle();
  assert.equal((await saved(orderId)).status, "refund_failed");
});

test("admins find an order whose second payment could not be returned", async () => {
  const orderId = newOrder();
  await start(orderId);
  await pay(orderId);
  const { providerOrderId } = await saved(orderId);
  const extra = await paySandboxOrder(providerOrderId, 10085);
  await deliver(captured(providerOrderId, extra.providerPaymentId));
  await settle();
  await markRefundFailed(extra.providerPaymentId);
  const { data } = await request("/?status=refund_failed", { auth: token(id(), "admin") });
  assert.deepEqual([data.total, data.payments[0].order, data.payments[0].status], [1, orderId, "succeeded"]);
});

test("a free order is reported as already confirmed", async () => {
  const { status, data } = await start(newOrder({ status: "confirmed", totalPrice: 0 }));
  assert.deepEqual([status, data.message], [409, "Order is already confirmed"]);
});
