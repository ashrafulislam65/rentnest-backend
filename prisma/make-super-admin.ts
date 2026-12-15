import 'dotenv/config';
import prisma from '../src/config/prisma.js';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npx tsx prisma/make-super-admin.ts you@example.com');
  process.exit(1);
}

const user = await prisma.user.findUnique({ where: { email } });
if (!user) {
  console.error('No user with that email. Register the account first.');
  process.exit(1);
}

await prisma.user.update({ where: { id: user.id }, data: { role: 'SUPER_ADMIN' } });
console.log(`${email} is now SUPER_ADMIN`);
await prisma.$disconnect();