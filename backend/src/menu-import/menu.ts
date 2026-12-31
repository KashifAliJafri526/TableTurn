import ExcelJS from "exceljs";

const outlets = ["TNR", "MYL", "ADY", "VEL", "ANN", "OMR"];

const headers = [
  "ITEM_CODE", "ITEM_NAME", "CATEGORY",
  ...outlets.map((outlet) => `RATE_${outlet}`),
  "GST%", "KITCHEN", "TIMING", "COMBO_ITEMS",
  "DAILY_LIMIT", "ACTIVE",
];

function parseLimit(value: string): Map<string, number> {
  const result = new Map<string, number>();

  const uniform = value.match(/^(\d+)(?:\/day| per outlet)?$/i);
  if (uniform) {
    for (const outlet of outlets) {
      result.set(outlet, Number(uniform[1]));
    }
    return result;
  }

  const split = value.match(/^TNR\s+(\d+)\s+others\s+(\d+)$/i);
  if (split) {
    outlets.forEach((outlet) => {
      result.set(outlet, Number(outlet === "TNR" ? split[1] : split[2]));
    });
  }

  return result;
}

function parsePrice(value: string): number | null {
  if (!value) return null;

  const cleaned = value
    .replace(/₹|â‚¹/g, "")
    .replace(/,/g, "")
    .replace(/\/-/g, "")
    .trim();

  if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return Number.NaN;
  }

  const price = Number(cleaned);
  return price > 0 ? price : null;
}

export async function parseMenu(file: string) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);

  const sheet = workbook.getWorksheet("MENU_MASTER");

  if (
    !sheet ||
    !headers.every(
      (header, index) =>
        sheet.getRow(1).getCell(index + 1).text.trim() === header
    )
  ) {
    throw new Error("Expected MENU_MASTER with the original 15-column layout");
  }

  const get = (row: number, column: number) =>
    String(sheet.getRow(row).getCell(column).text || "").trim();

  const frequencies = new Map<string, number>();

  for (let row = 2; row <= sheet.rowCount; row++) {
    const code = get(row, 1).toUpperCase();
    if (code) frequencies.set(code, (frequencies.get(code) || 0) + 1);
  }

  const counts = { loaded: 0, corrected: 0, "left out": 0 };

  const rows = [];

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const codeRaw = get(rowNumber, 1);
    const code = codeRaw.toUpperCase();
    const name = get(rowNumber, 2);
    const category = get(rowNumber, 3);
    const gstRaw = get(rowNumber, 10);
    const kitchen = get(rowNumber, 11);
    const timing = get(rowNumber, 12);
    const combo = get(rowNumber, 13);
    const limitRaw = get(rowNumber, 14);
    const activeRaw = get(rowNumber, 15);

    const errors: string[] = [];
    const fixes: string[] = [];

    if (!code || !name || !category || !kitchen || !timing) {
      errors.push("Missing required item identity, kitchen station or timing");
    }

    if (code && (frequencies.get(code) || 0) > 1) {
      errors.push("Repeated item code requires client reconciliation");
    }

    const gst = gstRaw === "" ? null : Number(gstRaw);
    if (gst !== 5 && gst !== 18) {
      errors.push(`GST requires confirmation: ${gstRaw || "blank"}`);
    }

    const activeValue = activeRaw.toUpperCase();
    let active: boolean | null = null;

    if (activeValue === "Y") active = true;
    else if (["N", "NO", "INACTIVE"].includes(activeValue)) active = false;
    else errors.push(`Unknown active flag: ${activeRaw || "blank"}`);

    if (active !== null && activeRaw !== activeValue) {
      fixes.push(`Normalized active flag ${activeRaw} to ${activeValue}`);
    }

    if (codeRaw !== code) fixes.push("Uppercased item code");

    const limits = parseLimit(limitRaw);
    if (limitRaw && limits.size === 0) {
      errors.push(`Unrecognized daily limit: ${limitRaw}`);
    }

    const rates = outlets.map((outlet, index) => {
      const rawPrice = get(rowNumber, index + 4);
      const price = parsePrice(rawPrice);

      if (Number.isNaN(price)) {
        errors.push(`${outlet} price needs review: ${rawPrice}`);
      } else if (price === null) {
        fixes.push(`${outlet} blank/zero price excluded from this outlet`);
      } else if (String(price) !== rawPrice.replace(/₹|â‚¹|,|\/-/g, "").trim()) {
        fixes.push(`Normalized ${outlet} price`);
      }

      return {
        outlet,
        price,
        dailyLimit: limits.get(outlet) ?? null,
      };
    });

    const status = errors.length
      ? "left out"
      : fixes.length
        ? "corrected"
        : "loaded";

    counts[status]++;

    rows.push({
      row: rowNumber,
      code,
      name,
      status,
      reason: errors.length
        ? errors.join("; ")
        : fixes.join("; ") || "Passed validation",
      details: {
        category,
        gst,
        kitchen,
        timing,
        combo,
        rates,
        active,
      },
    });
  }

  return { counts, rows };
}
