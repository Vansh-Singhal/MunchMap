const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { ZodError } = require("zod");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const rabbitmq = require("../dist/config/rabbitmq");
const mailer = require("../dist/config/mailer");
const { createApp } = require("../dist/index");
const { handleEvent } = require("../dist/controllers/eventController");
const { sendEmails } = require("../dist/utils/emailSender");
const { dispatchNotificationEvents } = require("../dist/utils/notificationEvents");
const { emailContent } = require("../dist/utils/emailContent");
const Notification = require("../dist/models/Notification").default;

Object.assign(process.env, { JWT_KEY: "notification-test-key", NOTIFICATION_SERVICE_KEY: "internal-test-key" });
const id = () => new mongoose.Types.ObjectId().toString();
const studentId = id(), ownerId = id(), vendorId = id(), orderId = id();
const auth = (account, role = "student") => jwt.sign({ id: account, role }, process.env.JWT_KEY);
const orderEvent = (type, extra = {}) => ({ eventId: randomUUID(), type, occurredAt: new Date().toISOString(),
  orderId, userId: studentId, vendorId, orderNumber: 90, dailyNumber: 7, outletName: "Cafe", ...extra });
let mongo, server, internal, baseUrl, emails, live, mailError, accountStatus, keys;
const request = async (path, { method = "GET", account = studentId } = {}) => {
  const response = await fetch(baseUrl + path, { method, headers: account ? { Cookie: `token=${auth(account)}` } : {} });
  return { status: response.status, data: await response.json() };
};
const settle = async () => { await sendEmails(); await sendEmails(); await dispatchNotificationEvents(); };
const saved = (user) => Notification.find({ user }).sort({ _id: 1 }).select("+email +pendingEvents");
const retryNow = () => Notification.updateMany({ "email.status": "pending" }, { $set: { "email.nextAttemptAt": new Date(0) } });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Notification.init();
  internal = http.createServer((req, res) => {
    keys.push(req.headers["x-service-key"]);
    const vendor = req.url === `/api/vendor/internal/${vendorId}/owner`;
    const status = vendor ? 200 : accountStatus;
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(vendor ? { success: true, owner: ownerId }
      : { success: status === 200, user: { name: "Sam <b>", email: "sam@example.test" } }));
  }).listen(0, "127.0.0.1");
  await once(internal, "listening");
  process.env.USER_SERVICE_URL = `http://127.0.0.1:${internal.address().port}/api`;
  process.env.VENDOR_SERVICE_URL = `http://127.0.0.1:${internal.address().port}/api/vendor`;
  rabbitmq.isRabbitMqEnabled = () => true;
  rabbitmq.publishEvent = async (routingKey, _eventId, body) => { live.push([routingKey, String(body.userId), String(body.notificationId)]); };
  mailer.isMailEnabled = () => true;
  mailer.sendEmail = async (email) => {
    if (mailError) throw mailError;
    emails.push(email);
  };
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/notifications`;
});
after(async () => {
  await Promise.all([server, internal].map((value) => new Promise((resolve) => value.close(resolve))));
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await settle();
  await Notification.deleteMany({});
  emails = [];
  live = [];
  keys = [];
  mailError = undefined;
  accountStatus = 200;
});

test("a repeated event gives one notification, one email and one live update", async () => {
  const event = orderEvent("order.accepted");
  await Promise.all([handleEvent(event), handleEvent(event)]);
  await handleEvent(event);
  await settle();
  const [notification, ...others] = await saved(studentId);
  assert.equal(others.length, 0);
  assert.equal(notification.body, "Order #7 was accepted by Cafe.");
  assert.equal(notification.email.status, "sent");
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, "sam@example.test");
  assert.deepEqual(live, [["notification.created", studentId, notification.id]]);
  assert.ok(keys.every((key) => key === "internal-test-key"));
});

test("paid orders notify the side that did not act", async () => {
  await handleEvent(orderEvent("order.confirmed"));
  await handleEvent(orderEvent("order.completed"));
  for (const cancelledBy of ["student", "vendor", "system"]) {
    await handleEvent(orderEvent("order.cancelled", { cancelledBy, confirmed: true }));
  }
  await settle();
  assert.deepEqual((await saved(ownerId)).map(({ type }) => type), ["order.confirmed", "order.cancelled", "order.cancelled"]);
  assert.deepEqual((await saved(studentId)).map(({ type, email }) => [type, email.status]),
    [["order.confirmed", "sent"], ["order.completed", "none"], ["order.cancelled", "sent"], ["order.cancelled", "sent"]]);
  assert.match((await saved(studentId))[2].body, /Any payment will be returned in full/);
});

test("vendors never hear about unpaid orders", async () => {
  for (const cancelledBy of ["student", "system"]) {
    await handleEvent(orderEvent("order.cancelled", { cancelledBy, confirmed: false }));
  }
  await settle();
  assert.equal((await saved(ownerId)).length, 0);
  assert.deepEqual((await saved(studentId)).map(({ body }) => body), ["Order #7 from Cafe was cancelled because it was not paid in time."]);
  assert.equal(emails.length, 0);
});

test("refunds are announced with their amount", async () => {
  await handleEvent({ eventId: "r", type: "payment.refunded", occurredAt: new Date().toISOString(), userId: studentId, orderId, amountPaise: 10085 });
  await settle();
  assert.equal((await saved(studentId))[0].body, "₹100.85 is on its way back to your payment method.");
  assert.equal(emails.length, 1);
});

test("owners hear whether their outlet was approved", async () => {
  for (const type of ["outlet.approved", "outlet.rejected"]) {
    await handleEvent({ eventId: type, type, occurredAt: new Date().toISOString(), vendorId });
  }
  await settle();
  assert.deepEqual((await saved(ownerId)).map(({ title }) => title), ["Your outlet was approved", "Your outlet was not approved"]);
  assert.equal(emails.length, 2);
});

test("temporary email problems are retried and permanent ones are not", async () => {
  mailError = Object.assign(new Error("busy"), { code: "EENVELOPE", responseCode: 451 });
  await handleEvent(orderEvent("order.accepted"));
  await settle();
  let [notification] = await saved(studentId);
  assert.equal(notification.email.status, "pending");
  assert.ok(notification.email.nextAttemptAt > new Date());
  mailError = undefined;
  await settle();
  assert.equal(emails.length, 0);
  await retryNow();
  await settle();
  assert.equal(emails.length, 1);
  await Notification.deleteMany({});
  mailError = Object.assign(new Error("no such mailbox"), { code: "EENVELOPE", responseCode: 550 });
  await handleEvent(orderEvent("order.accepted"));
  await settle();
  [notification] = await saved(studentId);
  assert.equal(notification.email.status, "failed");
});

test("old events and missing accounts get no email", async () => {
  await handleEvent(orderEvent("order.accepted", { occurredAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }));
  accountStatus = 404;
  await handleEvent(orderEvent("order.accepted"));
  await settle();
  assert.deepEqual((await saved(studentId)).map(({ email }) => email.status), ["skipped", "skipped"]);
  assert.equal(emails.length, 0);
});

test("deleting an account removes its notifications only", async () => {
  await handleEvent(orderEvent("order.cancelled", { cancelledBy: "student", confirmed: true }));
  await handleEvent({ eventId: "p", type: "user.password_changed", occurredAt: new Date().toISOString(), userId: studentId });
  await settle();
  assert.equal(emails[0].subject, "Your password was changed");
  await handleEvent({ eventId: "d", type: "user.deleted", occurredAt: new Date().toISOString(), userId: studentId });
  assert.deepEqual([(await saved(studentId)).length, (await saved(ownerId)).length], [0, 1]);
});

test("malformed events are rejected", async () => {
  for (const event of [{}, { type: "order.confirmed" }, orderEvent("order.cancelled"), orderEvent("order.accepted", { userId: "x" })]) {
    await assert.rejects(handleEvent(event), ZodError);
  }
});

test("people read and mark only their own notifications", async () => {
  for (let index = 0; index < 3; index += 1) await handleEvent(orderEvent("order.accepted"));
  await handleEvent(orderEvent("order.cancelled", { cancelledBy: "student", confirmed: true }));
  await settle();
  assert.equal((await request("/", { account: null })).status, 401);
  const { data } = await request("/?limit=2");
  assert.deepEqual([data.count, data.total, data.unreadCount], [2, 3, 3]);
  assert.deepEqual(Object.keys(data.notifications[0]).sort(), ["_id", "body", "createdAt", "orderId", "title", "type"]);
  const [{ _id }] = data.notifications;
  for (const [path, method] of [["", "GET"], ["/read", "PATCH"]]) {
    assert.equal((await request(`/${_id}${path}`, { method, account: ownerId })).status, 404);
  }
  const read = await request(`/${_id}/read`, { method: "PATCH" });
  assert.ok(read.data.notification.readAt);
  assert.equal((await request(`/${_id}/read`, { method: "PATCH" })).data.notification.readAt, read.data.notification.readAt);
  assert.equal((await request("/?unreadOnly=true")).data.total, 2);
  assert.equal((await request("/read", { method: "PATCH" })).status, 200);
  assert.equal((await request("/")).data.unreadCount, 0);
  assert.equal((await request("/", { account: ownerId })).data.unreadCount, 1);
  for (const path of ["/?limit=51", "/?unreadOnly=maybe", "/bad"]) assert.equal((await request(path)).status, 400);
});

test("names and texts are escaped in HTML emails", () => {
  const { html, text } = emailContent('Sam <b>"x"', "Title", "Tea & <script>");
  assert.match(html, /Sam &lt;b&gt;&quot;x&quot;.*Tea &amp; &lt;script&gt;/s);
  assert.match(text, /Tea & <script>/);
});
