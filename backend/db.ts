import { PrismaClient } from "./generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
	connectionString: process.env.DATABASE_URL!,
});

export const prisma = new PrismaClient({
	adapter,
});

//we can use variable prisma to access the database in our application 