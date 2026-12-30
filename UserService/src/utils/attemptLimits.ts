import { RateLimiterAbstract } from "rate-limiter-flexible";
import { getAttemptLimits } from "./config";
import { createLimiter, useLimit } from "./rateLimiter";
import { logger } from "./logger";

const minutes = 60, hours = 60 * minutes;

interface AttemptLimiters {
  loginPerVisitor: RateLimiterAbstract;
  loginPerEmail: RateLimiterAbstract;
  registration: RateLimiterAbstract;
  password: RateLimiterAbstract;
}

let limiters: AttemptLimiters | undefined;

const getLimiters = (): AttemptLimiters => {
  if (limiters) return limiters;
  const limits = getAttemptLimits();
  limiters = {
    loginPerVisitor: createLimiter({ name: "login:visitor", points: limits.loginPerVisitor, seconds: 15 * minutes }),
    loginPerEmail: createLimiter({ name: "login:email", points: limits.loginPerEmail, seconds: hours }),
    registration: createLimiter({ name: "registration", points: limits.registration, seconds: hours }),
    password: createLimiter({ name: "password", points: limits.password, seconds: 15 * minutes }),
  };
  return limiters;
};

const clear = async (action: Promise<unknown>): Promise<void> => {
  try { await action; } catch { logger.error("Attempt limit could not be cleared"); }
};

export const useLoginAttempt = async (email: string, address: string): Promise<number> => {
  const { loginPerVisitor, loginPerEmail } = getLimiters();
  return await useLimit(loginPerVisitor, `${email}|${address}`) || useLimit(loginPerEmail, email);
};

export const clearLoginAttempts = async (email: string, address: string): Promise<void> => {
  const { loginPerVisitor, loginPerEmail } = getLimiters();
  await Promise.all([clear(loginPerVisitor.delete(`${email}|${address}`)), clear(loginPerEmail.reward(email, 1))]);
};

export const useRegistration = (address: string): Promise<number> => useLimit(getLimiters().registration, address);

export const usePasswordAttempt = (userId: string): Promise<number> => useLimit(getLimiters().password, userId);

export const clearPasswordAttempts = (userId: string): Promise<void> => clear(getLimiters().password.delete(userId));
