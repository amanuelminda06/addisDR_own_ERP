import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { PrismaClient } from "@prisma/client-sqlite";
import type { Prisma } from "@prisma/client";
import { toNumber } from "@/lib/utils";
import {
  createSale,
  settleSaleLine,
  voidSale,
  getSalesOverview,
} from "@/lib/sales";

const DB_URL = "file:/tmp/kilo/sales-test.sqlite";
const db = new PrismaClient({ datasources: { db: { url: DB_URL } } });
const tx = db as unknown as Prisma.TransactionClient;

const exec = (sql: string) => db.$executeRawUnsafe(sql);

beforeAll(async () => {
  await exec(`DROP TABLE IF EXISTS "SaleSettlement";`);
  await exec(`DROP TABLE IF EXISTS "SaleLine";`);
  await exec(`DROP TABLE IF EXISTS "Sale";`);
  await exec(`DROP TABLE IF EXISTS "AuditLog";`);
  await exec(`DROP TABLE IF EXISTS "Client";`);
  await exec(`DROP TABLE IF EXISTS "User";`);

  await exec(`
    CREATE TABLE "User" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "username" TEXT NOT NULL UNIQUE,
      "email" TEXT NOT NULL UNIQUE,
      "passwordHash" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "createdAt" NOT NULL,
      "updatedAt" NOT NULL
    );
  `);
  await exec(`
    CREATE TABLE "Client" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "createdAt" NOT NULL,
      "updatedAt" NOT NULL
    );
  `);
  await exec(`
    CREATE TABLE "Sale" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "clientId" TEXT,
      "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
      "total" REAL NOT NULL DEFAULT 0,
      "notes" TEXT,
      "createdAt" NOT NULL,
      "updatedAt" NOT NULL
    );
  `);
  await exec(`
    CREATE TABLE "SaleLine" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "saleId" TEXT NOT NULL,
      "item" TEXT NOT NULL,
      "quantity" INTEGER NOT NULL DEFAULT 1,
      "unitPrice" REAL NOT NULL,
      "total" REAL NOT NULL,
      "amountReceived" REAL NOT NULL DEFAULT 0,
      "balance" REAL NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PAID',
      "settledAt",
      "notes" TEXT,
      "createdAt" NOT NULL,
      "updatedAt" NOT NULL
    );
  `);
  await exec(`
    CREATE TABLE "SaleSettlement" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "saleLineId" TEXT NOT NULL,
      "amount" REAL NOT NULL,
      "settledAt" NOT NULL,
      "userId" TEXT NOT NULL,
      "notes" TEXT,
      "createdAt" NOT NULL
    );
  `);
  await exec(`
    CREATE TABLE "AuditLog" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "entityType" TEXT NOT NULL,
      "entityId" TEXT NOT NULL,
      "action" TEXT NOT NULL,
      "summary" TEXT NOT NULL,
      "changes" TEXT,
      "actorEmail" TEXT,
      "createdAt" NOT NULL
    );
  `);
  await db.$connect();
});

afterAll(async () => {
  await db.$disconnect();
});

beforeEach(async () => {
  await exec(`DELETE FROM "SaleSettlement";`);
  await exec(`DELETE FROM "SaleLine";`);
  await exec(`DELETE FROM "Sale";`);
  await exec(`DELETE FROM "AuditLog";`);
  await exec(`DELETE FROM "Client";`);
  await exec(`DELETE FROM "User";`);
});

const actor = { id: "rec-1", email: "receptionist@example.com" };
const num = (value: unknown): number => toNumber(value);

async function seedActorAndPatient() {
  await db.user.create({
    data: {
      id: actor.id,
      username: "receptionist",
      email: actor.email,
      passwordHash: "x",
      name: "Receptionist",
    },
  });
  await db.client.create({ data: { id: "patient-1", name: "John Doe" } });
  await db.client.create({ data: { id: "patient-2", name: "Jane Roe" } });
}

describe("recording a sale", () => {
  it("records a line paid in full by default with no paid field", async () => {
    await seedActorAndPatient();
    const { saleId, lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [
        { item: "Card", quantity: 1, unitPrice: 500, notFullyPaid: false, amountReceived: "", notes: null },
      ],
    });

    expect(saleId).toBeDefined();
    expect(lines[0].item).toBe("Card");
    expect(num(lines[0].total)).toBe(500);
    expect(num(lines[0].amountReceived)).toBe(500);
    expect(num(lines[0].balance)).toBe(0);
    expect(lines[0].status).toBe("PAID");

    // No initial settlement row for a fully paid line.
    const settlements = await db.saleSettlement.findMany({
      where: { saleLineId: lines[0].id },
    });
    expect(settlements).toHaveLength(0);

    const sale = await db.sale.findUnique({ where: { id: saleId } });
    expect(sale?.status).toBe("CONFIRMED");
  });

  it("records a partly paid line with balance = total minus amount received now", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [
        {
          item: "Glasses",
          quantity: 1,
          unitPrice: 3000,
          notFullyPaid: true,
          amountReceived: 1500,
          notes: null,
        },
      ],
    });

    expect(num(lines[0].total)).toBe(3000);
    expect(num(lines[0].balance)).toBe(1500);
    expect(lines[0].status).toBe("PARTIAL");

    const line = await db.saleLine.findUnique({ where: { id: lines[0].id } });
    expect(num(line?.amountReceived)).toBe(1500);

    // The initial partial payment is recorded as a settlement with date, amount and user.
    const settlements = await db.saleSettlement.findMany({
      where: { saleLineId: lines[0].id },
    });
    expect(settlements).toHaveLength(1);
    expect(num(settlements[0].amount)).toBe(1500);
    expect(settlements[0].userId).toBe(actor.id);
    expect(settlements[0].settledAt).toBeInstanceOf(Date);
  });

  it("marks a line unpaid when nothing is received yet", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [
        { item: "Frame", quantity: 1, unitPrice: 900, notFullyPaid: true, amountReceived: 0, notes: null },
      ],
    });
    expect(lines[0].status).toBe("UNPAID");
    expect(num(lines[0].balance)).toBe(900);
  });
});

describe("sales overview", () => {
  it("shows the total unpaid amount and number of patients who owe it", async () => {
    await seedActorAndPatient();
    await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });
    await createSale(tx, actor, {
      clientId: "patient-2",
      lines: [{ item: "Card", quantity: 1, unitPrice: 500, notFullyPaid: false, amountReceived: "", notes: null }],
    });
    await createSale(tx, actor, {
      clientId: "patient-2",
      lines: [{ item: "Exam", quantity: 1, unitPrice: 700, notFullyPaid: true, amountReceived: 0, notes: null }],
    });

    const overview = await getSalesOverview(tx);
    expect(overview.totalUnpaid).toBe(1500 + 700);
    expect(overview.patientCount).toBe(2);
    expect(overview.lines).toHaveLength(2);
  });
});

describe("settling an unpaid balance", () => {
  it("reduces the balance and supports partial settlements until paid in full", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });
    const lineId = lines[0].id;

    const first = await settleSaleLine(tx, actor, {
      saleLineId: lineId,
      amount: 1000,
      notes: "First part",
    });
    expect(num(first.balance)).toBe(500);
    expect(first.status).toBe("PARTIAL");
    expect(first.settledAt).toBeNull();

    const second = await settleSaleLine(tx, actor, {
      saleLineId: lineId,
      amount: 500,
      notes: "Final part",
    });
    expect(num(second.balance)).toBe(0);
    expect(second.status).toBe("PAID");
    expect(second.settledAt).toBeInstanceOf(Date);

    // Leaves the unpaid list.
    const overview = await getSalesOverview(tx);
    expect(overview.totalUnpaid).toBe(0);
    expect(overview.patientCount).toBe(0);
    expect(overview.lines).toHaveLength(0);

    const updated = await db.saleLine.findUnique({ where: { id: lineId } });
    expect(updated?.status).toBe("PAID");
    expect(num(updated?.balance)).toBe(0);
  });

  it("records each settlement with date, amount and user", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });

    await settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 1000 });
    await settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 500 });

    const settlements = await db.saleSettlement.findMany({
      where: { saleLineId: lines[0].id },
      orderBy: { settledAt: "asc" },
    });
    expect(settlements).toHaveLength(3);
    expect(settlements.map((s) => num(s.amount))).toEqual([1500, 1000, 500]);
    expect(settlements.every((s) => s.userId === actor.id)).toBe(true);
    expect(settlements.every((s) => s.settledAt instanceof Date)).toBe(true);
  });

  it("rejects a settlement of zero or less", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });

    await expect(
      settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 0 }),
    ).rejects.toThrow(/greater than zero/);
    await expect(
      settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: -10 }),
    ).rejects.toThrow(/greater than zero/);
  });

  it("rejects a settlement above the balance", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });

    await expect(
      settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 2000 }),
    ).rejects.toThrow(/cannot exceed/);

    // Balance unchanged after rejection.
    const line = await db.saleLine.findUnique({ where: { id: lines[0].id } });
    expect(num(line?.balance)).toBe(1500);
  });

  it("cannot settle a line that is already paid in full", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Card", quantity: 1, unitPrice: 500, notFullyPaid: false, amountReceived: "", notes: null }],
    });
    await expect(
      settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 10 }),
    ).rejects.toThrow(/already paid in full/);
  });
});

describe("audit log", () => {
  it("writes every sale line, partial payment and settlement to the audit log", async () => {
    await seedActorAndPatient();
    const { lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });

    await settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 500 });

    const saleAudits = await db.auditLog.findMany({ where: { entityType: "Sale" } });
    const lineAudits = await db.auditLog.findMany({ where: { entityType: "SaleLine" } });
    const settlementAudits = await db.auditLog.findMany({ where: { entityType: "SaleSettlement" } });

    expect(saleAudits).toHaveLength(1);
    expect(lineAudits).toHaveLength(1);
    expect(settlementAudits).toHaveLength(2); // initial payment + settlement
    expect(settlementAudits.every((a) => a.actorEmail === actor.email)).toBe(true);
  });
});

describe("locked confirmed sales and voids", () => {
  it("voids a confirmed sale and removes it from the unpaid list", async () => {
    await seedActorAndPatient();
    const { saleId, lines } = await createSale(tx, actor, {
      clientId: "patient-1",
      lines: [{ item: "Glasses", quantity: 1, unitPrice: 3000, notFullyPaid: true, amountReceived: 1500, notes: null }],
    });

    await voidSale(tx, actor, saleId);

    const sale = await db.sale.findUnique({ where: { id: saleId } });
    expect(sale?.status).toBe("VOIDED");

    const overview = await getSalesOverview(tx);
    expect(overview.totalUnpaid).toBe(0);
    expect(overview.lines).toHaveLength(0);

    await expect(
      settleSaleLine(tx, actor, { saleLineId: lines[0].id, amount: 500 }),
    ).rejects.toThrow(/voided sale/);
  });
});
