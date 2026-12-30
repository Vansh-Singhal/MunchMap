import { randomUUID } from "node:crypto";
import { getRedis } from "../config/redis";
import { getCacheSeconds } from "./config";
import { logger } from "./logger";

type Redis = NonNullable<ReturnType<typeof getRedis>>;

const prefix = "cache:vendor:v1";
const versionSeconds = 3600;
const pauseMs = 5000;

const loading = new Map<string, Promise<string | undefined>>();
let pausedUntil = 0;

export const cacheCounts = { hit: 0, miss: 0, skipped: 0 };

const attempt = async <T>(command: Promise<T>): Promise<T | undefined> => {
  try {
    return await command;
  } catch {
    pausedUntil = Date.now() + pauseMs;
    return undefined;
  }
};

const versionKey = (scope: string): string => `${prefix}:version:${scope}`;

const findPageKey = async (redis: Redis, scope: string, page: string): Promise<string | undefined> => {
  let version = await attempt(redis.get(versionKey(scope)));
  if (version === null) {
    await attempt(redis.set(versionKey(scope), randomUUID(), { EX: versionSeconds, NX: true }));
    version = await attempt(redis.get(versionKey(scope)));
  }
  return version ? `${prefix}:${scope}:${version}:${page}` : undefined;
};

const loadPage = (redis: Redis, key: string, load: () => Promise<string | undefined>): Promise<string | undefined> => {
  const current = loading.get(key);
  if (current) return current;
  const seconds = Math.ceil(getCacheSeconds() * (0.8 + Math.random() * 0.4));
  const started = load().then(async (body) => {
    if (body) await attempt(redis.set(key, body, { EX: seconds }));
    return body;
  }).finally(() => loading.delete(key));
  loading.set(key, started);
  return started;
};

export const readPublic = async (
  scope: string, page: string, live: boolean, load: () => Promise<string | undefined>
): Promise<string | undefined> => {
  const redis = live || Date.now() < pausedUntil ? undefined : getRedis();
  const key = redis && await findPageKey(redis, scope, page);
  if (!redis || !key) {
    cacheCounts.skipped += 1;
    return load();
  }
  const cached = await attempt(redis.get(key));
  if (cached) {
    cacheCounts.hit += 1;
    return cached;
  }
  cacheCounts.miss += 1;
  return loadPage(redis, key, load);
};

export const clearPublic = async (...scopes: string[]): Promise<void> => {
  const redis = getRedis();
  if (!redis) return;
  await Promise.all(scopes.map((scope) =>
    attempt(redis.set(versionKey(scope), randomUUID(), { EX: versionSeconds }))));
};

export const reportCacheUse = (): NodeJS.Timeout => setInterval(() => {
  const { hit, miss, skipped } = cacheCounts;
  if (hit + miss + skipped === 0) return;
  logger.info(`Cache use: ${hit} hits, ${miss} misses, ${skipped} skipped`);
  Object.assign(cacheCounts, { hit: 0, miss: 0, skipped: 0 });
}, 5 * 60 * 1000).unref();
