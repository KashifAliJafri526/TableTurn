import { prisma } from "../db/prisma";

export class OutletRepository {
  async findByIdForCompany(
    outletId: string,
    companyId: string
  ) {
    return prisma.outlet.findFirst({
      where: {
        id: outletId,
        companyId: companyId,
      },
    });
  }
}

export const outletRepository = new OutletRepository();
