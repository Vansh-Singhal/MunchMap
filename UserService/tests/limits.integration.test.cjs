const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");

Object.assign(process.env, { JWT_KEY: "limit-test-key", TRUST_PROXY: "1", LOGIN_LIMIT_PER_EMAIL: "8", REGISTRATION_LIMIT: "4" });
const { createApp } = require("../dist/index");
const User = require("../dist/models/User").default;

let mongo, server, baseUrl;
const send = async (path, body, { method = "POST", address = "10.0.0.1", cookie } = {}) => {
  const response = await fetch(baseUrl + path, { method, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-Forwarded-For": address, ...(cookie ? { Cookie: cookie } : {}) } });
  return { status: response.status, headers: response.headers, data: await response.json() };
};
const register = (email, address) =>
  send("/auth/register", { name: "Student", email, contact: "1", password: "right", role: "student" }, { address });
const login = (email, password, address) => send("/auth/login", { email, password, role: "student" }, { address });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await User.init();
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  for (const name of ["a", "b", "c"]) await register(`${name}@example.test`, "10.9.0.1");
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

test("simultaneous wrong logins cannot exceed the limit, and one visitor cannot lock out another", async () => {
  const results = await Promise.all(Array.from({ length: 12 }, () => login("a@example.test", "wrong", "10.0.0.1")));
  assert.equal(results.filter(({ status }) => status === 401).length, 5);
  assert.equal(results.filter(({ status }) => status === 429).length, 7);
  const blocked = await login("A@example.test", "right", "10.0.0.1");
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.message, /Try again in 15 minutes/);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.equal((await login("a@example.test", "right", "10.0.0.2")).status, 200);
});

test("correct logins clear the count", async () => {
  for (let round = 0; round < 4; round += 1) {
    for (let attempt = 0; attempt < 1; attempt += 1) assert.equal((await login("b@example.test", "wrong")).status, 401);
    for (let attempt = 0; attempt < 3; attempt += 1) assert.equal((await login("b@example.test", "right")).status, 200);
  }
});

test("attempts spread over many addresses are still limited, for known and unknown accounts alike", async () => {
  for (const email of ["c@example.test", "unknown@example.test"]) {
    const messages = new Set();
    for (let index = 0; index < 8; index += 1) {
      const { status, data } = await login(email, "wrong", `10.2.0.${index}`);
      assert.equal(status, 401);
      messages.add(data.message);
    }
    assert.deepEqual([...messages], ["Email or password incorrect for role"]);
    assert.equal((await login(email, "wrong", "10.2.0.99")).status, 429);
  }
});

test("registrations and wrong current passwords are limited", async () => {
  assert.equal((await register("d@example.test", "10.9.0.1")).status, 201);
  assert.equal((await register("e@example.test", "10.9.0.1")).status, 429);
  assert.equal((await register("e@example.test", "10.9.0.2")).status, 201);
  const cookie = (await login("d@example.test", "right", "10.3.0.1")).headers.get("set-cookie").split(";")[0];
  const change = (currentPassword) =>
    send("/users/me/password", { currentPassword, newPassword: "next" }, { method: "PUT", cookie });
  for (let index = 0; index < 5; index += 1) assert.equal((await change("wrong")).status, 400);
  assert.equal((await change("right")).status, 429);
});
