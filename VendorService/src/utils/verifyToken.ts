import jwt, { JwtPayload } from "jsonwebtoken";

const options = { algorithms: ["HS256" as const] };

// While the signing key is being replaced, JWT_PREVIOUS_KEY keeps existing logins valid.
export const verifyToken = (token: string, key: string): JwtPayload | string => {
  const previousKey = process.env.JWT_PREVIOUS_KEY;
  try {
    return jwt.verify(token, key, options);
  } catch (error: unknown) {
    if (!previousKey) throw error;
    return jwt.verify(token, previousKey, options);
  }
};
