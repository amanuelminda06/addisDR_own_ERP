"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/datetime";
import {
  settleSaleLineAction,
  voidSaleAction,
  type SaleFormState,
} from "@/lib/actions/sales";
import { Button } from "@/components/ui/Button";
import { StatCard } from "@/components/ui/StatCard";

const initialState: SaleFormState = null;

type UnpaidLine = {
  id: string;
  item: string;
  total: number;
  amountReceived: number;
  balance: number;
  status: string;
  createdAt: Date;
  sale: {
    id: string;
    createdAt: Date;
    clientId: string | null;
    client: { name: string } | null;
  };
  settlements: Array<{
    id: string;
    amount: number;
    settledAt: Date;
    user: { name: string } | null;
  }>;
};

export function UnpaidSalesList({
  lines,
  totalUnpaid,
  patientCount,
}: {
  lines: UnpaidLine[];
  totalUnpaid: number;
  patientCount: number;
}) {
  const [state, formAction, pending] = useActionState(settleSaleLineAction, initialState);
  const [voidState, voidFormAction] = useActionState(voidSaleAction, initialState);
  const router = useRouter();
  const [openLineId, setOpenLineId] = useState<string | null>(null);

  useEffect(() => {
    if (state?.success) {
      setOpenLineId(null);
      router.refresh();
    }
  }, [state?.success, router]);

  useEffect(() => {
    if (voidState?.success) router.refresh();
  }, [voidState?.success, router]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total unpaid" value={formatCurrency(totalUnpaid)} tone="warning" />
        <StatCard label="Patients owing" value={String(patientCount)} />
        <StatCard label="Unpaid lines" value={String(lines.length)} />
      </div>

      {state?.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state?.success ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 flex items-center justify-between">
          {state.success}
          <button
            type="button"
            className="text-xs underline underline-offset-4 text-emerald-700"
            onClick={() => {
              setOpenLineId(null);
              router.refresh();
            }}
          >
            Done
          </button>
        </p>
      ) : null}

      {voidState?.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {voidState.error}
        </p>
      ) : null}
      {voidState?.success ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {voidState.success}
        </p>
      ) : null}

      {lines.length === 0 ? (
        <div className="rounded-lg border border-slate-200 p-6 text-center text-slate-500">
          No unpaid sale lines. All sales are paid in full.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2 font-medium">Patient</th>
                <th className="px-5 py-2 font-medium">Sale date</th>
                <th className="px-5 py-2 font-medium">Item</th>
                <th className="px-5 py-2 text-right font-medium">Total</th>
                <th className="px-5 py-2 text-right font-medium">Received</th>
                <th className="px-5 py-2 text-right font-medium">Balance</th>
                <th className="px-5 py-2 font-medium">Status</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((line) => {
                return (
                  <tr key={line.id} className="group">
                    <td className="px-5 py-2 text-slate-700 whitespace-nowrap">
                      {line.sale.client?.name ?? "—"}
                    </td>
                    <td className="px-5 py-2 text-slate-600 whitespace-nowrap">
                      {formatDate(line.createdAt)}
                    </td>
                    <td className="px-5 py-2 text-slate-700">{line.item}</td>
                    <td className="px-5 py-2 text-right tabular-nums text-slate-900">
                      {formatCurrency(line.total)}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums text-emerald-700">
                      {formatCurrency(line.amountReceived)}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums text-amber-700 font-medium">
                      {formatCurrency(line.balance)}
                    </td>
                    <td className="px-5 py-2">
                      <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold bg-amber-50 text-amber-800">
                        {line.status === "PARTIAL" ? "Partially paid" : "Unpaid"}
                      </span>
                    </td>
                    <td className="px-5 py-2">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setOpenLineId(line.id)}
                          disabled={pending}
                        >
                          Settle
                        </Button>
                        <form action={voidFormAction}>
                          <input type="hidden" name="saleId" value={line.sale.id} />
                          <Button
                            type="submit"
                            variant="danger"
                            size="sm"
                          >
                            Void sale
                          </Button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {openLineId && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Settle balance</h3>
          <form action={formAction} className="space-y-3">
            <input type="hidden" name="saleLineId" value={openLineId} />
            <input
              type="hidden"
              name="settledAt"
              defaultValue={new Date().toISOString().slice(0, 10)}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="settle-amount" className="field-label">
                  Amount received now (ETB) <span className="text-red-500">*</span>
                </label>
                <input
                  id="settle-amount"
                  name="amount"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="field-input"
                />
              </div>
              <div>
                <label htmlFor="settle-notes" className="field-label">
                  Notes
                </label>
                <input
                  id="settle-notes"
                  name="notes"
                  maxLength={1000}
                  className="field-input"
                  placeholder="Optional"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpenLineId(null)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save settlement"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
