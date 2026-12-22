import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const companyName = "Shree Annapoorna Foods Pvt. Ltd.";

const outletNames = [
  "T. Nagar",
  "Mylapore",
  "Adyar",
  "Velachery",
  "Anna Nagar",
  "Thoraipakkam (OMR)",
];

async function main() {
  // Find the company or create it if it does not exist.
  let company = await prisma.company.findFirst({
    where: { name: companyName },
  });

  if (!company) {
    company = await prisma.company.create({
      data: { name: companyName },
    });

    console.log(`Created company: ${company.name}`);
  } else {
    console.log(`Company already exists: ${company.name}`);
  }

  // Create missing outlets without duplicating existing ones.
  for (const name of outletNames) {
    const outlet = await prisma.outlet.upsert({
      where: {
        companyId_name: {
          companyId: company.id,
          name,
        },
      },
      update: {},
      create: {
        name,
        companyId: company.id,
      },
    });

    console.log(`Verified outlet: ${outlet.name}`);
  }

  console.log("Annapoorna company and outlet seeding completed.");
}

main()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
