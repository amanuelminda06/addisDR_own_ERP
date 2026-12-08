import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { toNumber } from "@/lib/utils";
import { requireUser } from "@/lib/auth";
import { formatCurrency, formatPercent } from "@/lib/currency";
import { formatDate, zonedNow } from "@/lib/datetime";
import { LEAD_PRIORITY_LABELS, LEAD_STATUS_LABELS } from "@/lib/labels";
import {
  isLeadStale,
  summarizePipeline,
  buildLeadWhere,
  activeFilterCount,
  type LeadStatusValue,
  type LeadPriorityValue,
  type LeadFilters,
} from "@/lib/commercial";
import { LEAD_STATUSES, LEAD_PRIORITIES } from "@/lib/validation";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/Button";
import {
  PipelineBoard,
  type BoardLead,
} from "@/components/commercial/PipelineBoard";

export const metadata = { title: "Commercial" };
export const dynamic = "force-dynamic";

const STATUS_TONE: Record<
  LeadStatusValue,
  "neutral" | "info" | "warning" | "success" | "danger" | "brand"
> = {
  NEW: "neutral",
  CONTACTED: "info",
  QUALIFIED: "brand",
  PROPOSAL: "warning",
  NEGOTIATION: "warning",
  WON: "success",
  LOST: "danger",
};

const PRIORITY_TONE: Record<
  LeadPriorityValue,
  "muted" | "neutral" | "warning" | "danger"
> = { LOW: "muted", MEDIUM: "neutral", HIGH: "warning", URGENT: "danger" };

export default async function CommercialPage({
  searchParams,
}: {
  searchParams?: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {
  const user = await requireUser();
  const now = zonedNow();
  const params = (await searchParams) ?? {};

  const filters: LeadFilters = {
    q: params.q ? String(params.q) : undefined,
    status: (params.status
      ? String(params.status)
      : undefined) as LeadStatusValue | "" | undefined,
    priority: (params.priority
      ? String(params.priority)
      : undefined) as LeadPriorityValue | "" | undefined,
    category: params.category ? String(params.category) : undefined,
    source: params.source ? String(params.source) : undefined,
    area: params.area ? String(params.area) : undefined,
    minEstimatedValue: params.minEstimatedValue
      ? String(params.minEstimatedValue)
      : undefined,
    maxEstimatedValue: params.maxEstimatedValue
      ? String(params.maxEstimatedValue)
      : undefined,
    createdFrom: params.createdFrom ? String(params.createdFrom) : undefined,
    createdTo: params.createdTo ? String(params.createdTo) : undefined,
    expectedCloseFrom: params.expectedCloseFrom
      ? String(params.expectedCloseFrom)
      : undefined,
    expectedCloseTo: params.expectedCloseTo
      ? String(params.expectedCloseTo)
      : undefined,
    nextFollowUpFrom: params.nextFollowUpFrom
      ? String(params.nextFollowUpFrom)
      : undefined,
    nextFollowUpTo: params.nextFollowUpTo
      ? String(params.nextFollowUpTo)
      : undefined,
  };

  const where = buildLeadWhere(filters);

  const [leads, clients, activityCount] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: { marketingActivity: { select: { name: true } } },
    }),
    prisma.client.count(),
    prisma.marketingActivity.count(),
  ]);

  const summary = summarizePipeline(leads);

  const boardLeads: BoardLead[] = leads
    .filter((l) => l.status !== "WON" && l.status !== "LOST")
    .map((l) => ({
      id: l.id,
      name: l.name,
      company: l.company,
      status: l.status as LeadStatusValue,
      priority: l.priority as LeadPriorityValue,
      estimatedValue: toNumber(l.estimatedValue),
      probability: l.probability ?? 0,
      nextFollowUpLabel: l.nextFollowUpAt
        ? formatDate(l.nextFollowUpAt, "MMM d")
        : null,
      stale: isLeadStale(l.lastContactedAt, now),
    }));

  return (
    <div>
      <PageHeader
        title="Commercial"
        description="Leads, sales pipeline, clients and communication milestones."
        action={
          <Link href="/commercial/leads/new" className={buttonClasses("primary")}>
            <Icon name="Plus" className="h-4 w-4" />
            New lead
          </Link>
        }
      />

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Pipeline value"
          value={formatCurrency(summary.pipelineValue, user.currency)}
          hint={`${summary.open} open leads`}
          icon={<Icon name="Briefcase" className="h-4 w-4" />}
        />
        <StatCard
          label="Weighted pipeline"
          value={formatCurrency(summary.weightedPipeline, user.currency)}
          hint="Probability adjusted"
          tone="brand"
        />
        <StatCard
          label="Win rate"
          value={formatPercent(summary.winRate)}
          hint={`${summary.won} won · ${summary.lost} lost`}
          tone="success"
        />
        <StatCard
          label="Won value"
          value={formatCurrency(summary.wonValue, user.currency)}
          hint={`Avg deal ${formatCurrency(summary.averageDealSize, user.currency)}`}
          tone="success"
        />
      </section>

      <section className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total leads" value={summary.total} />
        <StatCard label="Open leads" value={summary.open} />
        <StatCard label="Clients" value={clients} />
        <StatCard label="Marketing activities" value={activityCount} />
      </section>

      <section className="mt-6">
        <Card>
          <CardHeader
            title="Sales pipeline"
            subtitle={`${summary.open} open opportunities`}
          />
          <CardBody>
            <PipelineBoard leads={boardLeads} currency={user.currency} />
          </CardBody>
        </Card>
      </section>

      <section className="mt-4">
        <Card>
          <CardHeader
            title="All leads"
            subtitle={`${summary.total} total · ${summary.won} won · ${summary.lost} lost`}
          />
          <CardBody className="p-0 sm:p-0">
            <form
              method="get"
              className="mt-4 grid gap-3 sm:grid-cols-4 lg:grid-cols-6 items-end"
            >
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs text-slate-500 mb-1">Search</label>
                <input
                  type="search"
                  name="q"
                  defaultValue={filters.q ?? ""}
                  placeholder="Name, company, contact, email, phone…"
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">Stage</label>
                <select
                  name="status"
                  defaultValue={filters.status ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                >
                  <option value="">Any stage</option>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {LEAD_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">Priority</label>
                <select
                  name="priority"
                  defaultValue={filters.priority ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                >
                  <option value="">Any priority</option>
                  {LEAD_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {LEAD_PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Category
                </label>
                <input
                  name="category"
                  defaultValue={filters.category ?? ""}
                  placeholder="Category / industry"
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">Source</label>
                <input
                  name="source"
                  defaultValue={filters.source ?? ""}
                  placeholder="Lead source"
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">Area</label>
                <input
                  name="area"
                  defaultValue={filters.area ?? ""}
                  placeholder="Area / location"
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Min value (ETB)
                </label>
                <input
                  name="minEstimatedValue"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={filters.minEstimatedValue ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Max value (ETB)
                </label>
                <input
                  name="maxEstimatedValue"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={filters.maxEstimatedValue ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Created from
                </label>
                <input
                  name="createdFrom"
                  type="date"
                  defaultValue={filters.createdFrom ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">Created to</label>
                <input
                  name="createdTo"
                  type="date"
                  defaultValue={filters.createdTo ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Expected close from
                </label>
                <input
                  name="expectedCloseFrom"
                  type="date"
                  defaultValue={filters.expectedCloseFrom ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="sm:col-span-1 lg:col-span-1">
                <label className="block text-xs text-slate-500 mb-1">
                  Expected close to
                </label>
                <input
                  name="expectedCloseTo"
                  type="date"
                  defaultValue={filters.expectedCloseTo ?? ""}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
              </div>
              <div className="col-span-full sm:col-span-2 lg:col-span-3 flex items-end gap-2">
                <button type="submit" className={buttonClasses("primary", "sm")}>
                  Apply filters
                </button>
                {activeFilterCount(filters) > 0 ? (
                  <Link
                    href="/commercial"
                    className={buttonClasses("ghost", "sm")}
                  >
                    Clear filters
                  </Link>
                ) : null}
              </div>
            </form>
            {leads.length === 0 ? (
              <div className="mt-4 p-4 sm:p-5">
                <EmptyState
                  icon={<Icon name="Users" className="h-6 w-6" />}
                  title="No leads match your filters"
                  description="Try adjusting your search or filters."
                  action={
                    <Link
                      href="/commercial"
                      className={buttonClasses("ghost", "sm")}
                    >
                      Clear filters
                    </Link>
                  }
                />
                {activeFilterCount(filters) === 0 ? (
                  <Link
                    href="/commercial/leads/new"
                    className={buttonClasses("primary", "sm", "mt-3")}
                  >
                    <Icon name="Plus" className="h-4 w-4 mr-2" />
                    New lead
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
                      <th className="px-4 py-3 font-medium sm:px-5">Lead</th>
                      <th className="px-4 py-3 font-medium">Stage</th>
                      <th className="px-4 py-3 font-medium">Priority</th>
                      <th className="px-4 py-3 text-right font-medium">Value</th>
                      <th className="px-4 py-3 text-right font-medium">
                        Expected close
                      </th>
                      <th className="px-4 py-3 text-right font-medium sm:px-5">
                        Next follow-up
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {leads.map((l) => {
                      const status = l.status as LeadStatusValue;
                      return (
                        <tr
                          key={l.id}
                          className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60"
                        >
                          <td className="px-4 py-3 sm:px-5">
                            <Link
                              href={`/commercial/leads/${l.id}`}
                              className="font-medium text-slate-800 hover:text-brand-700 hover:underline"
                            >
                              {l.name}
                            </Link>
                            {l.company || l.marketingActivity ? (
                              <p className="text-xs text-slate-400">
                                {l.company ?? "—"}
                                {l.marketingActivity
                                  ? ` · ${l.marketingActivity.name}`
                                  : ""}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[status]}>
                              {LEAD_STATUS_LABELS[status]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              tone={
                                PRIORITY_TONE[l.priority as LeadPriorityValue]
                              }
                            >
                              {LEAD_PRIORITY_LABELS[l.priority as LeadPriorityValue]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                            {formatCurrency(l.estimatedValue, user.currency)}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500">
                            {l.expectedCloseAt
                              ? formatDate(l.expectedCloseAt, "MMM d, yyyy")
                              : "—"}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500 sm:px-5">
                            {l.nextFollowUpAt
                              ? formatDate(l.nextFollowUpAt, "MMM d")
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </section>
    </div>
  );
}
