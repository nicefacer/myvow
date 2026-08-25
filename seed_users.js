const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  const password = 'password123';
  const hashedPassword = await bcrypt.hash(password, 10);

  const users = [
    { email: 'admin@myvow.app', role: 'SUPER_ADMIN', firstName: 'System', lastName: 'Admin' },
    { email: 'user@myvow.app', role: 'MEMBER', firstName: 'Regular', lastName: 'User' },
    { email: 'staff@myvow.app', role: 'STAFF', firstName: 'System', lastName: 'Staff' },
    { email: 'coach@myvow.app', role: 'STAFF', firstName: 'Life', lastName: 'Coach' },
    { email: 'ambassador@myvow.app', role: 'MEMBER', firstName: 'Brand', lastName: 'Ambassador' }
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {
        password: hashedPassword,
        role: u.role,
      },
      create: {
        email: u.email,
        password: hashedPassword,
        role: u.role,
        firstName: u.firstName,
        lastName: u.lastName,
      },
    });
    console.log(`User created/updated: ${u.email} / ${password} (Role: ${u.role})`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
