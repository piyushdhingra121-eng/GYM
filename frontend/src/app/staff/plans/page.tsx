import { Archive, Pencil, Plus, RotateCcw } from "lucide-react";
import { requireManager } from "@backend/auth";
import { q } from "@backend/db";
import { loadPlans } from "@backend/queries";
import { fmtMoney, toMajor } from "@backend/money";
import { todayStr } from "@backend/time";
import { savePlan, setPlanActive } from "@backend/actions/plans";
import { ActionForm, DialogButton, SubmitButton } from "@/components/client";
import { Badge, Card, EmptyState, Field, PageHeader, inputCls } from "@/components/ui";
import type { Plan } from "@backend/types";

export const metadata = { title: "Plans" };

function durationLabel(days: number) {
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "1 month" : `${days / 30} months`;
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weeks`;
  return `${days} days`;
}

function PlanFields({ plan, currency }: { plan?: Plan; currency: string }) {
  return (
    <>
      <Field label="Plan name">
        <input name="name" required minLength={2} maxLength={60} defaultValue={plan?.name ?? ""} placeholder="e.g. Quarterly" className={inputCls} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Price (${currency})`}>
          <input
            name="price"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            required
            defaultValue={plan ? toMajor(plan.price) : ""}
            className={inputCls}
          />
        </Field>
        <Field label="Length (days)" hint="30 = 1 month, 365 = 1 year">
          <input name="duration_days" type="number" inputMode="numeric" min="1" max="3650" required defaultValue={plan?.duration_days ?? 30} className={inputCls} />
        </Field>
      </div>
      <Field label="Description (optional)">
        <input name="description" maxLength={200} defaultValue={plan?.description ?? ""} placeholder="What's included" className={inputCls} />
      </Field>
    </>
  );
}

export default async function PlansPage() {
  const { club } = await requireManager("plans");
  const today = todayStr(club.timezone);
  const [plans, running] = await Promise.all([
    loadPlans(club.id),
    q<{ plan_id: number; n: number }>(
      `SELECT plan_id, COUNT(*) AS n FROM memberships
       WHERE club_id = ? AND status = 'active' AND end_date >= ? AND plan_id IS NOT NULL GROUP BY plan_id`,
      [club.id, today],
    ),
  ]);
  const counts = new Map(running.map((r) => [r.plan_id, Number(r.n)]));
  const sorted = [...plans].sort((a, b) => b.active - a.active || a.duration_days - b.duration_days || a.price - b.price);

  return (
    <>
      <PageHeader
        title="Plans"
        subtitle="The membership options you offer. Changing a price here doesn't change existing members."
        actions={
          <DialogButton
            variant="primary"
            label={
              <>
                <Plus className="size-5" /> Add plan
              </>
            }
            title="Add plan"
          >
            <ActionForm action={savePlan.bind(null, null)} submitLabel="Add plan">
              <PlanFields currency={club.currency} />
            </ActionForm>
          </DialogButton>
        }
      />

      {sorted.length === 0 ? (
        <Card>
          <EmptyState title="No plans yet">Add your first plan, for example “Monthly” or “Quarterly”.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((p) => (
            <Card key={p.id} className={`flex flex-col p-4 sm:p-5 ${p.active ? "" : "opacity-70"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">{p.name}</h2>
                  <p className="text-sm text-muted">{durationLabel(p.duration_days)}</p>
                </div>
                {!p.active && <Badge>Archived</Badge>}
              </div>
              <div className="tabular mt-3 text-3xl font-bold tracking-tight">{fmtMoney(p.price, club.currency)}</div>
              {p.description && <p className="mt-1 text-sm text-muted">{p.description}</p>}
              <p className="mt-3 text-sm">
                <span className="font-semibold">{counts.get(p.id) ?? 0}</span>
                <span className="text-muted"> members on this plan now</span>
              </p>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                <DialogButton
                  size="sm"
                  label={
                    <>
                      <Pencil className="size-4" /> Edit
                    </>
                  }
                  title={`Edit ${p.name}`}
                >
                  <ActionForm action={savePlan.bind(null, p.id)} submitLabel="Save changes">
                    <PlanFields plan={p} currency={club.currency} />
                  </ActionForm>
                </DialogButton>
                <form action={setPlanActive.bind(null, p.id, !p.active)}>
                  <SubmitButton variant="ghost" size="sm">
                    {p.active ? (
                      <>
                        <Archive className="size-4" /> Archive
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" /> Restore
                      </>
                    )}
                  </SubmitButton>
                </form>
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-4 text-sm text-muted">Archived plans can't be chosen for new memberships but stay on existing members' history.</p>
    </>
  );
}
