const { test } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { once } = require("node:events");
const { spawn } = require("node:child_process");

const freePort = async () => {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
};

test("a failed start ends the process, so that it can be restarted", { timeout: 30000 }, async () => {
  const child = spawn(process.execPath, ["dist/index.js"], { stdio: "ignore", env: { ...process.env,
    REDIS_URL: "redis://127.0.0.1:1", OPERATIONS_PORT: String(await freePort()), PORT: String(await freePort()),
    JWT_KEY: "startup-test-key", RABBITMQ_URL: "amqp://127.0.0.1:1",
    MONGO_URI: "mongodb://127.0.0.1:1/userdb?serverSelectionTimeoutMS=300" } });
  const timer = setTimeout(() => child.kill(), 20000);
  const [code] = await once(child, "exit");
  clearTimeout(timer);
  assert.equal(code, 1);
});
