import "dotenv/config";

import { createApp } from "./app";
import { prisma } from "./db/prisma";
import { createAuthenticate } from "./auth/authenticate";

import { outletRepository } from "./repositories/outlet.repository";
import { staffRepository } from "./repositories/staff.repository";
import { orderRepository } from "./repositories/order.repository";
import { menuImportQueue } from "./menu-import/queue";

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET, "utf8") < 32) {
  throw new Error("A secure JWT_SECRET of at least 32 bytes is required");
}

const authenticate = createAuthenticate(
  staffRepository,
  JWT_SECRET
);

const app = createApp({
  outletRepository,
  orderRepository,
  authenticate,
  menuImportQueue,
});

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`TableTurn API running on port ${PORT}`);
});

async function shutdown() {
  console.log("Shutting down TableTurn API...");

  server.close(async () => {
    await menuImportQueue.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

