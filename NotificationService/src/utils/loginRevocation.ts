import { JwtPayload } from "jsonwebtoken";
import { getRedis } from "../config/redis";

export const isLoginRevoked = async ({ id, at, iat }: JwtPayload): Promise<boolean> => {
  try {
    const before = Number(await getRedis()?.get(`login:revoked:${id}`) ?? 0);
    return (typeof at === "number" ? at : (iat ?? 0) * 1000) < before;
  } catch {
    return false;
  }
};
