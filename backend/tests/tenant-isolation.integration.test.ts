import { describe, it, expect } from "vitest";
import { prisma } from "../src/db/prisma";
import { outletRepository } from "../src/repositories/outlet.repository";

describe("PostgreSQL tenant isolation", () => {
  it("does not return Company B's outlet to Company A", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let companyAId: string | undefined;
    let companyBId: string | undefined;

    try {
      const companyA = await prisma.company.create({
        data: { name: `Tenant Test A ${suffix}` },
      });
      companyAId = companyA.id;

      const companyB = await prisma.company.create({
        data: { name: `Tenant Test B ${suffix}` },
      });
      companyBId = companyB.id;

      const outletB = await prisma.outlet.create({
        data: {
          name: `Private Outlet ${suffix}`,
          companyId: companyB.id,
        },
      });

      const result = await outletRepository.findByIdForCompany(
        outletB.id,
        companyA.id
      );

      expect(result).toBeNull();

      const companyBResult = await outletRepository.findByIdForCompany(
        outletB.id,
        companyB.id
      );

      expect(companyBResult).not.toBeNull();
    } finally {
      if (companyAId) {
        await prisma.company.deleteMany({
          where: { id: companyAId },
        });
      }

      if (companyBId) {
        await prisma.company.deleteMany({
          where: { id: companyBId },
        });
      }
    }
  });
});
