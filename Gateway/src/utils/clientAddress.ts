import { IncomingMessage } from "http";
import { getTrustedProxies } from "./config";

export const clientAddress = ({ socket, headers }: IncomingMessage): string => {
  const forwarded = [headers["x-forwarded-for"] ?? []].flat().join(",").split(",")
    .map((address) => address.trim()).filter(Boolean).reverse();
  const addresses = [socket.remoteAddress ?? "unknown", ...forwarded];
  return addresses[Math.min(getTrustedProxies(), addresses.length - 1)] ?? "unknown";
};
