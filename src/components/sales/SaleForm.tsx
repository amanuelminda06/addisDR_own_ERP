"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSaleAction, type SaleFormState } from "@/lib/actions/sales";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/currency";

const initialState: SaleFormState = null;

type SaleLineForm = {
  item: string;
  quantity: string;
  unitPrice: string;
  notFullyPaid: boolean;
  amountReceived: string;
  notes: string;
};

function blankLine(): SaleLineForm {
  return {
    item: "",
    quantity: "1",
    unitPrice: "0",
    notFullyPaid: false,
    amountReceived: "",
    notes: "",
  };
}

export function SaleForm({
  clients,
}: {
  clients: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(createSaleAction, initialState);
  const router = useRouter();
  const [clientId, setClientId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<SaleLineForm[]>([blankLine()]);

  useEffect(() => {
    if (state?.success) router.push("/sales");
  }, [state?.success, router]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    formAction(buildFormData());
  };

  const lineTotals = lines.map((l) => {
    const q = Number(l.quantity) || 1;
    const p = Number(l.unitPrice) || 0;
    return q * p;
  });

  const addLine = () => setLines([...lines, blankLine()]);
  const removeLine = (index: number) => {
    if (lines.length === 1) return;
    setLines(lines.filter((_, i) => i !== index));
  };

  const buildFormData = (): FormData => {
    const formData = new FormData();
    formData.set("clientId", clientId);
    formData.set("notes", notes);
    formData.set(
      "lines",
      JSON.stringify(
        lines.map((l) => ({
          item: l.item,
          quantity: Math.max(Number(l.quantity) || 1, 1),
          unitPrice: Number(l.unitPrice) || 0,
          notFullyPaid: l.notFullyPaid,
          amountReceived:
            l.notFullyPaid && l.amountReceived !== "" ? l.amountReceived : "",
          notes: l.notes,
        })),
      ),
    );
    return formData;
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {state?.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state?.success ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {state.success}
        </p>
      ) : null}

      <div>
        <label htmlFor="clientId" className="field-label">
          Patient <span className="text-red-500">*</span>
        </label>
        <select
          id="clientId"
          name="clientId"
          required
          defaultValue={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="field-input"
        >
          <option value="">— Select patient —</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="notes" className="field-label">
          Notes
        </label>
        <textarea
          id="notes"
          name="notes"
          rows={2}
          maxLength={1000}
          defaultValue={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="field-input"
        />
      </div>

      <div className="border rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-700">Sale lines</h3>
          <Button type="button" variant="outline" size="sm" onClick={addLine} disabled={pending}>
            Add line
          </Button>
        </div>
        <div className="space-y-3">
          {lines.map((line, index) => {
            const total = lineTotals[index];
            const received = line.notFullyPaid ? Number(line.amountReceived) || 0 : total;
            const balance = total - received;
            return (
              <div key={index} className="grid gap-3 sm:grid-cols-12 items-end border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                <div className="sm:col-span-3">
                  <label htmlFor={`item-${index}`} className="field-label">
                    Item <span className="text-red-500">*</span>
                  </label>
                  <input
                    id={`item-${index}`}
                    name={`lines[${index}].item`}
                    required
                    maxLength={160}
                    defaultValue={line.item}
                    onChange={(e) => {
                      const next = [...lines];
                      next[index].item = e.target.value;
                      setLines(next);
                    }}
                    className="field-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`qty-${index}`} className="field-label">
                    Qty
                  </label>
                  <input
                    id={`qty-${index}`}
                    type="number"
                    min="1"
                    defaultValue={line.quantity}
                    onChange={(e) => {
                      const next = [...lines];
                      next[index].quantity = e.target.value;
                      setLines(next);
                    }}
                    className="field-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`price-${index}`} className="field-label">
                    Unit price (ETB)
                  </label>
                  <input
                    id={`price-${index}`}
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={line.unitPrice}
                    onChange={(e) => {
                      const next = [...lines];
                      next[index].unitPrice = e.target.value;
                      setLines(next);
                    }}
                    className="field-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label block mb-1">
                    <input
                      type="checkbox"
                      defaultChecked={line.notFullyPaid}
                      onChange={(e) => {
                        const next = [...lines];
                        next[index].notFullyPaid = e.target.checked;
                        if (!e.target.checked) next[index].amountReceived = "";
                        setLines(next);
                      }}
                    />
                    Not fully paid
                  </label>
                  {line.notFullyPaid ? (
                    <input
                      id={`received-${index}`}
                      type="number"
                      step="0.01"
                      min="0"
                      defaultValue={line.amountReceived}
                      onChange={(e) => {
                        const next = [...lines];
                        next[index].amountReceived = e.target.value;
                        setLines(next);
                      }}
                      className="field-input"
                      placeholder="0.00"
                    />
                  ) : null}
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label block">Total</label>
                  <p className="text-right tabular-nums font-medium text-slate-900">
                    {formatCurrency(total)}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label block">Balance</label>
                  <p
                    className={`text-right tabular-nums font-medium ${
                      balance > 0 ? "text-amber-700" : "text-emerald-700"
                    }`}
                  >
                    {formatCurrency(balance)}
                  </p>
                </div>
                <div className="sm:col-span-2 flex items-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => removeLine(index)}
                    disabled={pending}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? "Recording…" : "Record sale"}
      </Button>
    </form>
  );
}
