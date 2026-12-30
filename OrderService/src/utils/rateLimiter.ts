import { RateLimiterAbstract, RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { getRedis } from "../config/redis";

interface LimitOptions {
  name: string;
  points: number;
  seconds: number;
}

export const createLimiter = ({ name, points, seconds }: LimitOptions): RateLimiterAbstract => {
  const options = { keyPrefix: `limit:${name}`, points, duration: seconds };
  const memory = new RateLimiterMemory(options);
  const redis = getRedis();
  return redis ? new RateLimiterRedis({
    ...options, storeClient: redis, useRedisPackage: true, rejectIfRedisNotReady: true, insuranceLimiter: memory,
  }) : memory;
};

export const useLimit = async (limiter: RateLimiterAbstract, key: string): Promise<number> => {
  try {
    await limiter.consume(key);
    return 0;
  } catch (rejection: unknown) {
    if (rejection instanceof RateLimiterRes) return Math.max(1, Math.ceil(rejection.msBeforeNext / 1000));
    console.error("Request limit unavailable", rejection instanceof Error ? rejection.name : "Unknown error");
    return 0;
  }
};
