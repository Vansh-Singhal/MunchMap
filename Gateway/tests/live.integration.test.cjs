const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { WebSocket } = require("ws");
const { createClient } = require("graphql-ws");
const { parseEvent } = require("../dist/config/rabbitmq");
const { createApolloGraphqlServer, createGraphqlSchema } = require("../dist/graphql/createApolloGraphqlServer");
const { createSubscriptionServer } = require("../dist/graphql/createSubscriptionServer");
const { broadcastEvent, livePubSub } = require("../dist/graphql/utils/livePubSub");

const vendorId = "507f1f77bcf86cd799439022", menuItemId = "507f1f77bcf86cd799439023", notificationId = "507f1f77bcf86cd799439024";
const loginOf = (id) => `x.${Buffer.from(JSON.stringify({ id })).toString("base64url")}.y`;
const outlet = { _id: vendorId, outletName: "Cafe", isOpen: true };
let upstream, gateway, sockets, port, apollo, calls, hidden, setCookie;

before(async () => {
  upstream = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push([req.method, req.url]);
    const send = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json", ...(setCookie ? { "Set-Cookie": setCookie } : {}) });
      res.end(JSON.stringify({ success: status === 200, message: status === 200 ? "OK" : "Not found", ...data }));
    };
    const account = JSON.parse(Buffer.from((req.headers.cookie ?? "").split(".")[1] ?? "", "base64url").toString() || "{}").id;
    if (req.url === "/users/me") return account ? send(200, { user: { _id: account } }) : send(401);
    if (req.url === "/users/me/password") return send(200);
    if (req.url === `/vendor/${vendorId}`) return hidden ? send(404) : send(200, { vendor: outlet });
    if (req.url.startsWith(`/menu/vendor/${vendorId}`)) return send(200, { menuItems: [] });
    if (req.url === `/menu/${menuItemId}`) return hidden ? send(404) : send(200, { menu: { _id: menuItemId, price: 25 } });
    if (req.url.startsWith("/notifications?")) return send(200, { notifications: [], total: 0, unreadCount: 0 });
    if (req.url === "/notifications/read") return send(200);
    if (req.url.startsWith(`/notifications/${notificationId}`)) return send(200, { notification: { _id: notificationId, title: "Hi" } });
    return send(404);
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const base = `http://127.0.0.1:${upstream.address().port}`;
  Object.assign(process.env, { USER_SERVICE_URL: base, VENDOR_SERVICE_URL: base + "/vendor", MENU_SERVICE_URL: base + "/menu",
    NOTIFICATION_SERVICE_URL: base + "/notifications" });
  apollo = await createApolloGraphqlServer();
  gateway = http.createServer();
  sockets = createSubscriptionServer(gateway, createGraphqlSchema(), async () => 0);
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  port = gateway.address().port;
});
after(async () => {
  await apollo.stop();
  for (const socket of sockets.clients) socket.terminate();
  await Promise.all([gateway, upstream].map((value) => new Promise((resolve) => value.close(resolve))));
});
beforeEach(() => {
  calls = [];
  hidden = false;
  setCookie = undefined;
});
const connect = (token, on = {}) => createClient({
  url: `ws://127.0.0.1:${port}/graphql`, retryAttempts: 0, on,
  webSocketImpl: class extends WebSocket {
    constructor(url, protocols) { super(url, protocols, { headers: token ? { Cookie: "token=" + token } : {} }); }
  },
});
const topics = () => Object.keys(livePubSub.subscriptions).length;
const subscribed = async (count) => {
  for (let attempt = 0; attempt < 100 && topics() !== count; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(topics(), count);
};
const first = async (query, token) => {
  const client = connect(token);
  try {
    for await (const result of client.iterate({ query })) return JSON.parse(JSON.stringify(result));
  } finally { await client.dispose(); }
};
const run = async (query, token = loginOf("sam")) => {
  const cookies = [];
  const contextValue = { cookies: { token }, req: {}, res: { append: (_name, value) => cookies.push(value),
    setHeader: (_name, value) => cookies.push(value) }, headers: {} };
  const { body } = await apollo.executeOperation({ query }, { contextValue });
  return { ...JSON.parse(JSON.stringify(body.singleResult)), cookies: cookies.flat() };
};

test("visitors receive the current outlet and menu item when they change", async () => {
  const open = [
    first(`subscription { outletUpdated(input: { vendorId: "${vendorId}" }) { success vendor { outletName isOpen } } }`),
    first(`subscription { menuUpdated(input: { vendorId: "${vendorId}" }) { success menuItemId menu { price } } }`),
  ];
  await subscribed(2);
  await broadcastEvent({ eventId: "1", type: "outlet.updated", vendorId });
  await broadcastEvent({ eventId: "2", type: "menu.updated", vendorId, menuItemId });
  const [outletResult, menuResult] = await Promise.all(open);
  assert.deepEqual(outletResult.data.outletUpdated, { success: true, vendor: { outletName: "Cafe", isOpen: true } });
  assert.deepEqual(menuResult.data.menuUpdated, { success: true, menuItemId, menu: { price: 25 } });
  await subscribed(0);
});

test("an outlet's menu keeps arriving after many updates", async () => {
  const client = connect(), menus = [];
  client.subscribe({ query: `subscription { outletUpdated(input: { vendorId: "${vendorId}" }) { vendor { menuItems { success } } } }` },
    { next: ({ data }) => menus.push(data.outletUpdated.vendor.menuItems), error() {}, complete() {} });
  await subscribed(1);
  for (let update = 1; update <= 12; update += 1) {
    await broadcastEvent({ eventId: String(update), type: "outlet.updated", vendorId });
    for (let attempt = 0; attempt < 100 && menus.length < update; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await client.dispose();
  await subscribed(0);
  assert.deepEqual([menus.length, menus.every((menu) => menu?.success)], [12, true]);
});

test("a hidden outlet or item is announced without its details", async () => {
  const open = [
    first(`subscription { outletUpdated(input: { vendorId: "${vendorId}" }) { success vendor { _id } } }`),
    first(`subscription { menuUpdated(input: { vendorId: "${vendorId}" }) { success menuItemId menu { _id } } }`),
  ];
  await subscribed(2);
  hidden = true;
  await broadcastEvent({ eventId: "1", type: "outlet.removed", vendorId });
  await broadcastEvent({ eventId: "2", type: "menu.updated", vendorId, menuItemId });
  const [outletResult, menuResult] = await Promise.all(open);
  assert.deepEqual(outletResult.data.outletUpdated, { success: false, vendor: null });
  assert.deepEqual(menuResult.data.menuUpdated, { success: false, menuItemId, menu: null });
  const refused = await first(`subscription { menuUpdated(input: { vendorId: "${vendorId}" }) { success } }`).catch((error) => ({ errors: error }));
  assert.equal(refused.errors[0].message, "Not found");
});

test("notifications reach only their owner", async () => {
  const query = "subscription { notificationReceived { notification { title } } }";
  const received = first(query, loginOf("sam"));
  await subscribed(1);
  await broadcastEvent({ eventId: "1", type: "notification.created", userId: "other", notificationId });
  assert.equal(calls.some(([, url]) => url.startsWith("/notifications/")), false);
  await broadcastEvent({ eventId: "2", type: "notification.created", userId: "sam", notificationId });
  assert.equal((await received).data.notificationReceived.notification.title, "Hi");
  const refused = await first(query).catch((error) => ({ errors: error }));
  assert.equal(refused.errors[0].message, "Not found");
});

test("ending a login closes that account's live connections only", async () => {
  const closed = [];
  const clients = ["sam", "sam", "kim"].map((account) => connect(loginOf(account), { closed: ({ code }) => closed.push([account, code]) }));
  const query = "subscription { notificationReceived { success } }";
  for (const client of clients) client.subscribe({ query }, { next() {}, error() {}, complete() {} });
  await subscribed(3);
  await broadcastEvent({ eventId: "1", type: "user.deleted", userId: "sam" });
  await subscribed(1);
  assert.deepEqual(closed, [["sam", 4499], ["sam", 4499]]);
  await Promise.all(clients.map((client) => client.dispose()));
  await subscribed(0);
});

test("malformed and unknown events are ignored", () => {
  const parse = (value) => parseEvent(Buffer.from(typeof value === "string" ? value : JSON.stringify(value)));
  assert.ok(parse({ eventId: "1", type: "user.deleted", userId: "a" }));
  for (const value of ["{", "null", { type: "order.created" }, { eventId: "1", type: "order.created", orderId: "a" },
    { eventId: "1", type: "constructor.x" }, { eventId: "1", type: "payment.done", userId: "a" }]) {
    assert.equal(parse(value), undefined);
  }
});

test("notification operations and the renewed login pass through the gateway", async () => {
  const list = await run("{ myNotifications(input: { limit: 5, unreadOnly: true }) { success unreadCount notifications { _id } } }");
  assert.deepEqual(list.data.myNotifications, { success: true, unreadCount: 0, notifications: [] });
  await run(`mutation { markNotificationRead(input: { notificationId: "${notificationId}" }) { success } }`);
  await run("mutation { markAllNotificationsRead { success } }");
  assert.deepEqual(calls, [["GET", "/notifications?offset=0&limit=5&unreadOnly=true"],
    ["PATCH", `/notifications/${notificationId}/read`], ["PATCH", "/notifications/read"]]);
  setCookie = "token=renewed; Path=/; HttpOnly";
  const changed = await run('mutation { updatePassword(input: { currentPassword: "a", newPassword: "b" }) { success } }');
  assert.equal(changed.data.updatePassword.success, true);
  assert.match(changed.cookies.join(), /token=renewed/);
});
