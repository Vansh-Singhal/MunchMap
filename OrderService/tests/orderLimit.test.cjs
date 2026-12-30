const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.ORDER_LIMIT_PER_MINUTE = "3";
const { limitOrders } = require("../dist/middlewares/orderLimit");

const attempt = async (userId) => {
  const result = { status: 200 };
  const res = { set: (name, value) => { result[name] = value; }, status: (code) => { result.status = code; return res; },
    json: (body) => { result.body = body; return res; } };
  await limitOrders({ userId }, res, () => {});
  return result;
};

test("each student has a separate order limit", async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => attempt("student-a")));
  assert.deepEqual(results.map(({ status }) => status), [200, 200, 200, 429, 429]);
  assert.ok(Number(results[4]["Retry-After"]) > 0);
  assert.match(results[4].body.message, /Too many orders/);
  assert.equal((await attempt("student-b")).status, 200);
});
