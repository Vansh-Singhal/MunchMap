const assert = require("node:assert/strict");
const http = require("node:http");
const { test, before, after, beforeEach } = require("node:test");
const { once } = require("node:events");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");

const { createHmac } = require("node:crypto");
Object.assign(process.env, { JWT_KEY: "razorpay-test-key", PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "key-secret", RAZORPAY_WEBHOOK_SECRET: "webhook-secret" });
const { createApp } = require("../dist/index");
const { createRazorpayProvider } = require("../dist/providers/razorpay");
const Payment = require("../dist/models/Payment").default;

let mongo, server, api, baseUrl, provider, calls, answers;
const capture = { providerPaymentId: "pay_1", amountPaise: 10085 };
const send = (body, signature) => fetch(baseUrl + "/webhooks/razorpay", { method: "POST", body,
  headers: { "Content-Type": "application/json", ...(signature ? { "X-Razorpay-Signature": signature } : {}) } });
const signed = (body, secret = "webhook-secret") => createHmac("sha256", secret).update(body).digest("hex");

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Payment.init();
  api = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ route: `${req.method} ${req.url}`, headers: req.headers, body: body ? JSON.parse(body) : undefined });
    const [status, data] = answers.shift() ?? [500, {}];
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }).listen(0, "127.0.0.1");
  await once(api, "listening");
  provider = createRazorpayProvider(`http://127.0.0.1:${api.address().port}/v1`);
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/payments`;
});
after(async () => {
  await Promise.all([server, api].map((value) => new Promise((resolve) => value.close(resolve))));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  calls = [];
  answers = [];
  await Payment.deleteMany({});
});

test("orders are created in paise with automatic capture and a fresh receipt", async () => {
  answers = [[200, { id: "order_1" }], [200, { id: "order_2" }]];
  const paymentId = "a".repeat(24);
  assert.equal(await provider.createOrder(10085, paymentId), "order_1");
  await provider.createOrder(10085, paymentId);
  const [{ route, headers, body }, second] = calls;
  assert.equal(route, "POST /v1/orders");
  assert.equal(headers.authorization, `Basic ${Buffer.from("rzp_test_key:key-secret").toString("base64")}`);
  assert.deepEqual([body.amount, body.currency, body.payment.capture], [10085, "INR", "automatic"]);
  assert.ok(body.receipt.length <= 40);
  assert.notEqual(body.receipt, second.body.receipt);
});

test("only captured payments count", async () => {
  answers = [[200, { items: ["failed", "authorized", "captured"].map((status, index) => ({ id: `pay_${index}`, amount: 10085, status })) }]];
  assert.deepEqual(await provider.findCaptures("order_1"), [{ providerPaymentId: "pay_2", amountPaise: 10085 }]);
});

test("refunds carry an idempotency key, and an earlier refund counts as done", async () => {
  answers = [[200, { id: "rfnd_1", status: "pending" }]];
  assert.equal(await provider.refund(capture, "refund-key-1"), "rfnd_1");
  assert.deepEqual([calls[0].route, calls[0].headers["x-refund-idempotency"], calls[0].body.amount],
    ["POST /v1/payments/pay_1/refund", "refund-key-1", 10085]);
  answers = [[400, {}], [200, { amount: 10085, amount_refunded: 10085 }]];
  assert.equal(await provider.refund(capture, "refund-key-1"), "already-refunded");
  answers = [[400, {}], [200, { amount: 10085, amount_refunded: 0 }]];
  await assert.rejects(provider.refund(capture, "refund-key-1"), { permanent: true });
  for (const status of [401, 409, 500]) {
    answers = [[status, {}]];
    await assert.rejects(provider.refund(capture, "refund-key-1"), { permanent: false });
  }
});

test("webhooks need a valid signature over the exact body", async () => {
  const payment = await Payment.create({ order: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(),
    amountPaise: 10085, provider: "razorpay", providerOrderId: "order_9" });
  const status = async () => (await Payment.findById(payment._id)).status;
  const body = JSON.stringify({ event: "payment.captured",
    payload: { payment: { entity: { id: "pay_9", order_id: "order_9", amount: 10085 } } } }, null, 2);
  for (const signature of [undefined, "bad", signed(body, "other"), signed(body + " ")]) {
    assert.equal((await send(body, signature)).status, 401);
  }
  assert.equal(await status(), "created");
  for (let index = 0; index < 2; index += 1) assert.equal((await send(body, signed(body))).status, 200);
  assert.equal(await status(), "succeeded");
  assert.equal((await Payment.findById(payment._id)).captures.length, 1);
  const other = JSON.stringify({ event: "payment.authorized", payload: {} });
  assert.equal((await send(other, signed(other))).status, 200);
  const unknown = body.replace("order_9", "order_unknown");
  assert.equal((await send(unknown, signed(unknown))).status, 200);
});

test("the sandbox is closed with a real provider, and live keys need permission", async () => {
  const cookie = `token=${jwt.sign({ id: String(new mongoose.Types.ObjectId()), role: "student" }, process.env.JWT_KEY)}`;
  const response = await fetch(baseUrl + "/sandbox", { method: "POST", body: JSON.stringify({ orderId: "a".repeat(24) }),
    headers: { "Content-Type": "application/json", Cookie: cookie } });
  assert.equal(response.status, 404);
  process.env.RAZORPAY_KEY_ID = "rzp_live_key";
  assert.throws(() => createRazorpayProvider(), /test keys/);
  process.env.ALLOW_LIVE_PAYMENTS = "true";
  assert.equal(createRazorpayProvider().publicKey, "rzp_live_key");
});
