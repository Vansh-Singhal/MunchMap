const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../dist/index");

const User = require("../dist/models/User").default;
let mongo, server, baseUrl, user;
const get = async (id, key) => {
  const response = await fetch(`${baseUrl}/${id}`, { headers: key ? { "X-Service-Key": key } : {} });
  return { status: response.status, data: await response.json() };
};

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  user = await User.create({ name: "Sam", email: "sam@example.com", contact: "1", password: "x", role: "student" });
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/internal/users`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

test("only the notification service can look up an email address", async () => {
  delete process.env.NOTIFICATION_SERVICE_KEY;
  for (const key of [undefined, "undefined"]) assert.equal((await get(user.id, key)).status, 403);
  process.env.NOTIFICATION_SERVICE_KEY = "internal-key";
  for (const key of [undefined, "wrong"]) assert.equal((await get(user.id, key)).status, 403);
  assert.deepEqual((await get(user.id, "internal-key")).data.user, { name: "Sam", email: "sam@example.com" });
  assert.equal((await get(new mongoose.Types.ObjectId(), "internal-key")).status, 404);
  assert.equal((await get("bad", "internal-key")).status, 400);
  await User.updateOne({ _id: user._id }, { $set: { deletedAt: new Date() } });
  assert.equal((await get(user.id, "internal-key")).status, 404);
});
