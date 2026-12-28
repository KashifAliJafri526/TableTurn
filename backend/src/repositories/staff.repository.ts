import { prisma } from "../db/prisma";

export class StaffRepository {
  async findActiveById(staffId: string) {
    return prisma.staff.findFirst({
      where: {
        id: staffId,
        isActive: true,
      },
      select: {
        id: true,
        companyId: true,
        outletId: true,
        stationId: true,
        role: true,
        isActive: true,
      },
    });
  }
}

export const staffRepository = new StaffRepository();
