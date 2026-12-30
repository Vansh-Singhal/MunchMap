import { createClient } from "redis";

type RedisClient = ReturnType<typeof createClient>;

let client: RedisClient | undefined;

export const connectRedis = (): void => {
  const url = process.env.REDIS_URL;
  if (!url) {
    console.log("REDIS_URL is not set; logins ended early are not checked");
    return;
  }
  let reported = false;
  client = createClient({
    url,
    disableOfflineQueue: true,
    commandOptions: { timeout: 200, rejectInFlight: true },
    socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(retries * 200, 10000) },
  });
  client.on("ready", () => {
    reported = false;
    console.log("Redis connected successfully");
  });
  client.on("error", () => {
    if (!reported) console.error("Redis unavailable, retrying");
    reported = true;
  });
  client.connect().catch(() => console.error("Redis connection failed"));
};

export const getRedis = (): RedisClient | undefined => client;
