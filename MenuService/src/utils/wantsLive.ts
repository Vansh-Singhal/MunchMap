import { Request } from "express";

export const wantsLive = (req: Request): boolean => req.get("Cache-Control") === "no-cache";
