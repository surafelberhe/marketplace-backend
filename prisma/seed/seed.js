const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const roles = [
    { name: "CUSTOMER", description: "Marketplace customer" },
    { name: "SELLER", description: "Marketplace seller" },
    { name: "ADMIN", description: "Marketplace administrator" }
  ];
  for (const role of roles) {
    await prisma.role.upsert({ where: { name: role.name }, update: { description: role.description }, create: role });
  }
  console.info(`Seeded ${roles.length} system roles`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => prisma.$disconnect());
