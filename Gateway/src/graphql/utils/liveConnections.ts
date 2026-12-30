import { WebSocket } from "ws";
import { RequestIdentity } from "../../utils/context";

const loginEndedCode = 4499;
const connections = new Map<string, Set<WebSocket>>();

// Services verify the login; this only finds the connections that carry it.
const accountIn = (token: string | undefined): string | undefined => {
  try {
    const payload: unknown = JSON.parse(Buffer.from(token?.split(".")[1] ?? "", "base64url").toString());
    return typeof payload === "object" && payload !== null && "id" in payload && typeof payload.id === "string"
      ? payload.id : undefined;
  } catch {
    return undefined;
  }
};

export const trackConnection = (socket: WebSocket, { cookies }: RequestIdentity): void => {
  const account = accountIn(cookies.token);
  if (!account) return;
  const open = connections.get(account) ?? new Set();
  connections.set(account, open.add(socket));
  socket.once("close", () => {
    open.delete(socket);
    if (!open.size && connections.get(account) === open) connections.delete(account);
  });
};

export const closeConnections = (account: string): void => {
  for (const socket of connections.get(account) ?? []) socket.close(loginEndedCode, "Log in again");
};
