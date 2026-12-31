import { Worker } from "bullmq";
import { parseMenu } from "./menu";
import { MENU_IMPORT_QUEUE, redisConnection } from "./queue";
import type { MenuImportJobData, MenuImportReport } from "./types";

const worker = new Worker<MenuImportJobData, MenuImportReport>(
  MENU_IMPORT_QUEUE,
  async (job) => {
    const file = process.env.MENU_IMPORT_FILE;

    if (!file) {
      throw new Error("MENU_IMPORT_FILE environment variable is required");
    }

    const parsed = await parseMenu(file);

    const report: MenuImportReport = {
      dryRun: true,
      companyId: job.data.companyId,
      counts: parsed.counts,
      rows: parsed.rows,
    };

    console.log(
      JSON.stringify({
        jobId: job.id,
        companyId: job.data.companyId,
        dryRun: true,
        counts: report.counts,
      })
    );

    return report;
  },
  { connection: redisConnection }
);

worker.on("completed", (job) => {
  console.log(`Menu dry-run job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(`Menu import job ${job?.id} failed:`, error);
});

worker.on("error", (error) => console.error("Menu worker error:", error));

async function shutdown() {
  await worker.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
