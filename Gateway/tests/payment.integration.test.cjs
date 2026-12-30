const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createApolloGraphqlServer } = require("../dist/graphql/createApolloGraphqlServer");

const orderId = "507f1f77bcf86cd799439021";
const checkout = { paymentId: "p", provider: "sandbox", publicKey: "k", providerOrderId: "o", amountPaise: 10085, amount: 100.85, currency: "INR" };
let upstream, apollo, seen, answer;

before(async () => {
  upstream = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen = { route: `${req.method} ${req.url}`, cookie: req.headers.cookie, body: body ? JSON.parse(body) : undefined };
    res.writeHead(answer.success ? 200 : 409, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Answer", ...answer }));
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  process.env.PAYMENT_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}/api/payments`;
  apollo = await createApolloGraphqlServer();
});
after(async () => {
  await apollo.stop();
  await new Promise((resolve) => upstream.close(resolve));
});
const run = async (query, reply) => {
  answer = { success: true, ...reply };
  const contextValue = { cookies: { token: "student" }, req: {}, res: {}, headers: {} };
  const { body } = await apollo.executeOperation({ query }, { contextValue });
  assert.equal(body.singleResult.errors, undefined);
  assert.equal(seen.cookie, "token=student");
  return JSON.parse(JSON.stringify(body.singleResult.data));
};
const input = `input: { orderId: "${orderId}" }`;

test("payment operations reach PaymentService with the student's login", async () => {
  const started = await run(`mutation { startPayment(${input}) { success checkout { providerOrderId amountPaise } } }`, { checkout });
  assert.deepEqual(started.startPayment.checkout, { providerOrderId: "o", amountPaise: 10085 });
  assert.deepEqual([seen.route, seen.body], ["POST /api/payments", { orderId }]);
  await run(`mutation { payInSandbox(${input}) { success } }`);
  assert.equal(seen.route, "POST /api/payments/sandbox");
  await run(`{ paymentForOrder(${input}) { payment { status } } }`, { payment: { status: "refund_failed" } });
  assert.equal(seen.route, `GET /api/payments/order/${orderId}`);
  await run("{ getAllPayments(input: { status: review }) { total } }", { payments: [], total: 0 });
  assert.equal(seen.route, "GET /api/payments?offset=0&limit=10&status=review");
});

test("a refused payment keeps its message", async () => {
  const { startPayment } = await run(`mutation { startPayment(${input}) { success message checkout { provider } } }`,
    { success: false, message: "Order is already cancelled" });
  assert.deepEqual(startPayment, { success: false, message: "Order is already cancelled", checkout: null });
});
