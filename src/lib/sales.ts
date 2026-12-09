import { Prisma } from "@prisma/client";
import type { SaleLineStatus, SaleStatus } from "@prisma/client";
import { zonedDateOnly } from "@/lib/datetime";
import { toNumber } from "@/lib/utils";

type Tx = Prisma.TransactionClient;

type SaleLineInput = {
  item: string;
  quantity: number;
  unitPrice: number;
  notFullyPaid: boolean;
  amountReceived: number | "";
  notes?: string | null;
};

function money(value: unknown): number {
  return toNumber(value);
}

function textOrNull(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function writeAudit(
  tx: Tx,
  input: {
    entityType: string;
    entityId: string;
    action: "CREATE" | "UPDATE" | "DELETE";
    summary: string;
    changes?: Prisma.InputJsonValue | null;
    actorEmail?: string | null;
  },
): Promise<void> {
  await tx.auditLog.create({
    data: {
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      summary: input.summary,
      changes: input.changes ?? undefined,
      actorEmail: input.actorEmail ?? null,
    },
  });
}

function lineStatus(total: number, amountReceived: number): SaleLineStatus {
  const balance = total - amountReceived;
  if (balance <= 0) return "PAID";
  if (amountReceived > 0) return "PARTIAL";
  return "UNPAID";
}

export async function createSale(
  tx: Tx,
  user: { id: string; email: string | null },
  data: { clientId: string; notes?: string | null; lines: SaleLineInput[] },
): Promise<{ saleId: string; lines: { id: string; item: string; total: number; amountReceived: number; balance: number; status: SaleLineStatus }[] }> {
  const sale = await tx.sale.create({
    data: {
      clientId: data.clientId,
      status: "CONFIRMED",
      total: 0,
      notes: textOrNull(data.notes),
    },
  });

    let saleTotal = 0;
    const createdLines: Array<{
      id: string;
      item: string;
      total: number;
      amountReceived: number;
      balance: number;
      status: SaleLineStatus;
    }> = [];

    for (const line of data.lines) {
      const quantity = line.quantity > 0 ? line.quantity : 1;
      const unitPrice = money(line.unitPrice);
      const total = unitPrice * quantity;

      let amountReceived = 0;
      let settledAt: Date | null = null;
      if (line.notFullyPaid) {
        amountReceived = money(line.amountReceived);
        if (amountReceived > total) amountReceived = total;
      } else {
        amountReceived = total;
      }

      const balance = total - amountReceived;
      const status = lineStatus(total, amountReceived);
      if (status === "PAID") settledAt = zonedDateOnly(new Date());

      const created = await tx.saleLine.create({
        data: {
          saleId: sale.id,
          item: line.item,
          quantity,
          unitPrice,
          total,
          amountReceived,
          balance,
          status,
          settledAt,
          notes: textOrNull(line.notes),
        },
      });

      saleTotal += total;
      createdLines.push({
        id: created.id,
        item: created.item,
        total,
        amountReceived,
        balance,
        status,
      });

      await writeAudit(tx, {
        entityType: "SaleLine",
        entityId: created.id,
        action: "CREATE",
        summary: `Recorded sale line ${created.item} ${total.toFixed(2)} ETB (balance ${balance.toFixed(2)} ETB)`,
        changes: {
          item: line.item,
          quantity,
          unitPrice,
          total,
          amountReceived,
          balance,
          status,
        },
        actorEmail: user.email,
      });

      if (amountReceived > 0 && status !== "PAID") {
        await tx.saleSettlement.create({
          data: {
            saleLineId: created.id,
            amount: amountReceived,
            settledAt: zonedDateOnly(new Date()),
            userId: user.id,
            notes: "Initial payment at sale",
          },
        });
        await writeAudit(tx, {
          entityType: "SaleSettlement",
          entityId: created.id,
          action: "CREATE",
          summary: `Initial payment ${amountReceived.toFixed(2)} ETB recorded for line ${created.item}`,
          changes: { saleLineId: created.id, amount: amountReceived, status },
          actorEmail: user.email,
        });
      }
    }

    await tx.sale.update({
      where: { id: sale.id },
      data: { total: saleTotal },
    });

    await writeAudit(tx, {
      entityType: "Sale",
      entityId: sale.id,
      action: "CREATE",
      summary: `Recorded sale ${saleTotal.toFixed(2)} ETB for client ${data.clientId}`,
      changes: { clientId: data.clientId, total: saleTotal, status: "CONFIRMED", lines: createdLines.length },
      actorEmail: user.email,
    });

    return { saleId: sale.id, lines: createdLines };
  }

export async function settleSaleLine(
  tx: Tx,
  user: { id: string; email: string | null },
  data: { saleLineId: string; amount: number; settledAt?: Date | string | null; notes?: string | null },
): Promise<{
  saleLineId: string;
  amount: number;
  balance: number;
  status: SaleLineStatus;
  settledAt: Date | null;
}> {
  const line = await tx.saleLine.findUnique({
    where: { id: data.saleLineId },
    include: { sale: true },
  });
  if (!line) throw new Error("Sale line not found.");
  if (line.sale.status === "VOIDED") throw new Error("Cannot settle a line on a voided sale.");
  if (line.status === "PAID") throw new Error("This line is already paid in full.");

  const amount = money(data.amount);
  if (!(amount > 0)) throw new Error("Amount must be greater than zero.");
  if (amount > money(line.balance)) throw new Error("Amount cannot exceed the outstanding balance.");

  const settledAtValue = data.settledAt ? zonedDateOnly(data.settledAt) : zonedDateOnly(new Date());
  const previousBalance = money(line.balance);
  const newReceived = money(line.amountReceived) + amount;
  const newBalance = previousBalance - amount;
  const status = lineStatus(money(line.total), newReceived);
  const settledAtField = status === "PAID" ? settledAtValue : line.settledAt ?? null;

  await tx.saleLine.update({
    where: { id: data.saleLineId },
    data: { amountReceived: newReceived, balance: newBalance, status, settledAt: settledAtField },
  });

  await tx.saleSettlement.create({
    data: {
      saleLineId: data.saleLineId,
      amount,
      settledAt: settledAtValue,
      userId: user.id,
      notes: textOrNull(data.notes),
    },
  });

  await writeAudit(tx, {
    entityType: "SaleSettlement",
    entityId: data.saleLineId,
    action: "CREATE",
    summary: `Settled ${amount.toFixed(2)} ETB on line ${line.item} (balance ${newBalance.toFixed(2)} ETB)`,
    changes: { saleLineId: data.saleLineId, amount, previousBalance, newBalance, status },
    actorEmail: user.email,
  });

  return {
    saleLineId: data.saleLineId,
    amount,
    balance: newBalance,
    status,
    settledAt: status === "PAID" ? settledAtValue : null,
  };
}

export async function voidSale(
  tx: Tx,
  user: { id: string; email: string | null },
  saleId: string,
): Promise<void> {
  const sale = await tx.sale.findUnique({ where: { id: saleId } });
  if (!sale) throw new Error("Sale not found.");
  if (sale.status === "VOIDED") throw new Error("Sale is already voided.");

  await tx.sale.update({ where: { id: saleId }, data: { status: "VOIDED" } });

  await writeAudit(tx, {
    entityType: "Sale",
    entityId: saleId,
    action: "UPDATE",
    summary: `Voided sale (${money(sale.total).toFixed(2)} ETB)`,
    changes: { status: { from: sale.status, to: "VOIDED" } },
    actorEmail: user.email,
  });
}

export async function getUnpaidSaleLines(tx: Tx) {
  return tx.saleLine.findMany({
    where: {
      balance: { gt: 0 },
      sale: { status: "CONFIRMED" },
    },
    include: {
      sale: { include: { client: true } },
    },
    orderBy: [{ sale: { createdAt: "asc" } }, { createdAt: "asc" }],
  });
}

export async function getSalesOverview(tx: Tx) {
  const lines = await getUnpaidSaleLines(tx);
  let totalUnpaid = 0;
  const patients = new Set<string | null>();
  for (const line of lines) {
    totalUnpaid += money(line.balance);
    if (line.sale.clientId) patients.add(line.sale.clientId);
  }
  return {
    totalUnpaid,
    patientCount: patients.size,
    lines,
  };
}

export async function getSaleLines(tx: Tx, saleId: string) {
  return tx.saleLine.findMany({
    where: { saleId },
    include: { settlements: { include: { user: true }, orderBy: { settledAt: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
}

export type { SaleStatus, SaleLineStatus };
