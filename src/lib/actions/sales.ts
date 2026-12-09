"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import {
  createSale,
  settleSaleLine,
  voidSale,
} from "@/lib/sales";
import { saleCreateSchema, saleSettleSchema } from "@/lib/validation";

export type SaleFormState = { error?: string; success?: string } | null;

function firstError(issues: { message: string }[]): string {
  return issues[0]?.message ?? "Invalid input";
}

export async function createSaleAction(
  _prev: SaleFormState,
  formData: FormData,
): Promise<SaleFormState> {
  const user = await requireUser();
  const parsed = saleCreateSchema.safeParse({
    clientId: formData.get("clientId") ?? "",
    notes: formData.get("notes") ?? "",
    lines: JSON.parse(String(formData.get("lines") ?? "[]")),
  });
  if (!parsed.success) return { error: firstError(parsed.error.issues) };
  const d = parsed.data;

  await createSale(prisma, user, {
    clientId: d.clientId,
    notes: d.notes ?? undefined,
    lines: d.lines.map((line) => ({
      ...line,
      quantity: typeof line.quantity === "number" ? line.quantity : 1,
    })),
  });

  revalidatePath("/sales");
  return { success: "Sale recorded." };
}

export async function settleSaleLineAction(
  _prev: SaleFormState,
  formData: FormData,
): Promise<SaleFormState> {
  const user = await requireUser();
  const parsed = saleSettleSchema.safeParse({
    saleLineId: formData.get("saleLineId") ?? "",
    amount: formData.get("amount") ?? "",
    settledAt: formData.get("settledAt") ?? "",
    notes: formData.get("notes") ?? "",
  });
  if (!parsed.success) return { error: firstError(parsed.error.issues) };
  const d = parsed.data;

  try {
    await settleSaleLine(prisma, user, {
      saleLineId: d.saleLineId,
      amount: d.amount,
      settledAt: d.settledAt ?? undefined,
      notes: d.notes ?? undefined,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not record settlement." };
  }

  revalidatePath("/sales");
  return { success: "Settlement recorded." };
}

export async function voidSaleAction(
  _prev: SaleFormState,
  formData: FormData,
): Promise<SaleFormState> {
  const user = await requireUser();
  const saleId = String(formData.get("saleId") ?? "");
  if (!saleId) return { error: "Sale is required." };

  try {
    await voidSale(prisma, user, saleId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not void sale." };
  }

  revalidatePath("/sales");
  return { success: "Sale voided." };
}
