const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createApolloGraphqlServer } = require("../dist/graphql/createApolloGraphqlServer");
const { loadOutlet } = require("../dist/graphql/utils/outletLoader");

const outletId = (index) => String(index).padStart(24, "a");
const outlet = (index) => ({ _id: outletId(index), outletName: `Outlet ${index}`, location: "A", isOpen: true, isActive: true,
  createdAt: "now", updatedAt: "now" });
const item = (index) => ({ _id: String(index).padStart(24, "b"), vendor: outletId(index), name: `Item ${index}`, price: 1 });
const order = (index, vendor) => ({ _id: String(index).padStart(24, "c"), vendor: outletId(vendor), outletName: `Saved ${vendor}` });
let upstream, apollo, calls, orders, outlets, vendorDown;

before(async () => {
  upstream = http.createServer((req, res) => {
    const url = new URL(req.url, "http://upstream");
    calls.push({ path: url.pathname, ids: url.searchParams.get("ids")?.split(","), cookie: req.headers.cookie });
    const send = (data, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: status === 200, message: status === 200 ? "OK" : "Unavailable", ...data }));
    };
    if (url.pathname === "/orders/me") return send({ orders });
    if (url.pathname === "/users/me") return send({ user: { _id: "owner", name: "V", email: "v", role: "vendor" } });
    if (url.pathname.startsWith("/menu/vendor/")) return send({ menuItems: [item(1)], limit: Number(url.searchParams.get("limit")) });
    if (vendorDown) return send({}, 503);
    if (url.pathname === "/vendor/batch") {
      const ids = url.searchParams.get("ids").split(",");
      return send({ vendors: outlets.filter(({ _id }) => ids.includes(_id)).reverse() });
    }
    if (url.pathname === "/vendor/user/owner") return send({ vendor: outlet(1) });
    return send({ vendors: outlets });
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const base = `http://127.0.0.1:${upstream.address().port}`;
  Object.assign(process.env, { USER_SERVICE_URL: base, ORDER_SERVICE_URL: base + "/orders",
    VENDOR_SERVICE_URL: base + "/vendor", MENU_SERVICE_URL: base + "/menu" });
  apollo = await createApolloGraphqlServer();
});
after(async () => {
  await apollo.stop();
  await new Promise((resolve) => upstream.close(resolve));
});
beforeEach(() => {
  calls = [];
  vendorDown = false;
  outlets = [1, 2, 3].map(outlet);
});
const run = async (query, token = "student") => {
  const contextValue = { cookies: { token }, req: {}, res: {}, headers: {} };
  const { body } = await apollo.executeOperation({ query }, { contextValue });
  return JSON.parse(JSON.stringify(body.singleResult));
};
const batches = () => calls.filter(({ path }) => path === "/vendor/batch");

test("ten orders with their outlets cause one outlet call, matched by ID", async () => {
  orders = [1, 2, 3, 4, 1, 2, 3, 4, 1, 1].map((vendor, index) => order(index, vendor));
  const { data, errors } = await run("{ myOrders { orders { vendor outletName outlet { _id outletName } } } }");
  assert.equal(errors, undefined);
  assert.equal(batches().length, 1);
  assert.deepEqual(batches()[0].ids, [1, 2, 3, 4].map(outletId));
  for (const { vendor, outlet: found, outletName } of data.myOrders.orders) {
    if (vendor === outletId(4)) assert.deepEqual([found, outletName], [null, "Saved 4"]);
    else assert.equal(found._id, vendor);
  }
});

test("a failing outlet service empties only the outlets", async () => {
  vendorDown = true;
  orders = [order(1, 1), order(2, 2)];
  const { data, errors } = await run("{ myOrders { orders { _id outlet { _id } } } }");
  assert.deepEqual(data.myOrders.orders.map(({ _id, outlet: found }) => [_id, found]), orders.map(({ _id }) => [_id, null]));
  assert.equal(errors.length, 2);
});

test("different users never share loaded outlets", async () => {
  orders = [order(1, 1)];
  const query = "{ myOrders { orders { outlet { _id } } } }";
  await Promise.all([run(query, "first"), run(query, "second")]);
  assert.deepEqual(batches().map(({ cookie }) => cookie).sort(), ["token=first", "token=second"]);
});

test("live connections load the outlet again for every update", async () => {
  const live = { cookies: {}, live: true }, single = { cookies: {} };
  for (const ctx of [live, live, single, single]) await loadOutlet(outletId(1), ctx);
  assert.equal(batches().length, 3);
  await Promise.all([loadOutlet(outletId(1), live), loadOutlet(outletId(1), live)]);
  assert.deepEqual(batches()[3].ids, [outletId(1)]);
});

test("outlets return their menus, up to ten outlets per request", async () => {
  const query = "{ getAllVendors { vendors { outletName menuItems(input: { limit: 5 }) { limit menuItems { name outlet { outletName } } } } } }";
  const first = await run(query);
  assert.equal(first.errors, undefined);
  assert.deepEqual(first.data.getAllVendors.vendors[0].menuItems,
    { limit: 5, menuItems: [{ name: "Item 1", outlet: { outletName: "Outlet 1" } }] });
  outlets = Array.from({ length: 12 }, (_, index) => outlet(index));
  const large = await run(query);
  assert.equal(large.data.getAllVendors.vendors.filter(({ menuItems }) => menuItems).length, 10);
  assert.equal(large.errors.length, 2);
  assert.match(large.errors[0].message, /at most 10 outlets/);
});

test("a vendor's account includes its outlet", async () => {
  const { data } = await run("{ currentUser { user { role } outlet { outletName } } }");
  assert.equal(data.currentUser.outlet.outletName, "Outlet 1");
});
