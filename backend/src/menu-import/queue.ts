import { Queue } from "bullmq";
import type { MenuImportJobData } from "./types";

export const MENU_IMPORT_QUEUE = "tableturn-menu-imports";

export const redisConnection = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT || 6379),
  maxRetriesPerRequest: null,
};

export const menuImportQueue = new Queue<MenuImportJobData>(
  MENU_IMPORT_QUEUE,
  { connection: redisConnection }
);
