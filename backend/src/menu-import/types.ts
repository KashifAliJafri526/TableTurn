export interface MenuImportJobData {
  companyId: string;
  requestedBy: string;
}

export interface MenuImportReport {
  dryRun: true;
  companyId: string;
  counts: {
    loaded: number;
    corrected: number;
    "left out": number;
  };
  rows: unknown[];
}
