import { getRedis } from "../config/redis";
import { logger } from "./logger";

const loginSeconds = 24 * 60 * 60;

export const revokeLogins = async (userId: string, before: Date): Promise<void> => {
  const redis = getRedis(), key = `login:revoked:${userId}`;
  if (!redis) return;
  try {
    if (Number(await redis.get(key)) >= before.getTime()) return;
    await redis.set(key, String(before.getTime()), { EX: loginSeconds });
  } catch {
    logger.error("Logins could not be revoked in other services");
  }
};
