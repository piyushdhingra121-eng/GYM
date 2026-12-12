import Link from "next/link";
import { Download } from "lucide-react";
import { requireManager } from "@backend/auth";
import { q } from "@backend/db";
import { revenueByMonth, revenueLastMonthToDate } from "@backend/queries";
import { fmtMoney } from "@backend/money";
import { fmtDate, fmtMonthLong, todayStr } from "@backend/time";
import { RevenueBars } from "@/components/charts";
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatTile, buttonCls } from "@/components/ui";

export const metadata = { title: "Revenue" };

interface Payment {
  id: number;
  amount: number;
  kind: string;
  method: string;
  status: string;
  paid_on: string;
  member_id: number;
  name: string;
  member_no: string;
}

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer" };
const KIND: Record<string, string> = { new: "New member", renewal: "Renewal", other: "Other" };

export default async function RevenuePage() {
  const { club } = await requireManager("revenue");
  const today = todayStr(club.timezone);
  const cur = club.currency;

  const [rev, lastSame, recent] = await Promise.all([
    revenueByMonth(club.id, today, 12),
    revenueLastMonthToDate(club.id, today),
    q<Payment>(
      `SELECT p.id, p.amount, p.kind, p.method, p.status, p.paid_on, p.member_id, m.name, m.member_no
       FROM payments p JOIN members m ON m.id = p.member_id
       WHERE p.club_id = ? ORDER BY p.paid_on DESC, p.id DESC LIMIT 25`,
      [club.id],
    ),
  ]);

  const thisMonth = rev[rev.length - 1];
  const lastMonth = rev[rev.length - 2];
  const total12 = rev.reduce((a, r) => a + r.total, 0);
  const monthsWithSales = rev.filter((r) => r.total !== 0).length || 1;
  const delta = lastSame > 0 ? Math.round(((thisMonth.total - lastSame) / lastSame) * 100) : null;

  return (
    <>
      <PageHeader
        title="Revenue"
        subtitle="Money collected, month by month"
        actions={
          <>
            <a href="/api/export/payments" className={buttonCls("secondary")}>
              <Download className="size-4" /> Payments CSV
            </a>
            <a href="/api/export/members" className={buttonCls("secondary")}>
              <Download className="size-4" /> Members CSV
            </a>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="This month"
          value={fmtMoney(thisMonth.total, cur)}
          hint={
            delta != null ? (
              <span className={delta >= 0 ? "font-semibold text-success" : "font-semibold text-danger"}>
                {delta >= 0 ? "+" : ""}
                {delta}% vs same days last month
              </span>
            ) : (
              `${thisMonth.count} payments`
            )
          }
        />
        <StatTile label="Last month" value={fmtMoney(lastMonth?.total ?? 0, cur)} hint={`${lastMonth?.count ?? 0} payments`} tone="info" />
        <StatTile label="Last 12 months" value={fmtMoney(total12, cur)} hint={`${rev.reduce((a, r) => a + r.count, 0)} payments`} tone="success" />
        <StatTile label="Average per month" value={fmtMoney(Math.round(total12 / monthsWithSales), cur)} hint={`Over ${monthsWithSales} months`} tone="warning" />
      </div>

      <Card className="mt-4 p-4 sm:p-5">
        <h2 className="mb-4 text-base font-semibold">Revenue by month</h2>
        <RevenueBars data={rev} currency={cur} height={208} />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Monthly breakdown" subtitle="Refunds are subtracted" />
          <div className="overflow-x-auto px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
            <table className="w-full min-w-[22rem] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-medium text-muted">
                  <th className="py-2 pr-3 font-medium">Month</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">New</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Renewals</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="py-2 pl-3 text-right font-medium">Payments</th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-border">
                {[...rev].reverse().map((r) => (
                  <tr key={r.ym}>
                    <td className="py-2.5 pr-3 font-medium">{fmtMonthLong(r.ym)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-muted sm:table-cell">{fmtMoney(r.new, cur)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-muted sm:table-cell">{fmtMoney(r.renewal + r.other, cur)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{fmtMoney(r.total, cur)}</td>
                    <td className="py-2.5 pl-3 text-right text-muted">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Recent payments" />
          {recent.length === 0 ? (
            <EmptyState title="No payments yet" />
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {recent.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <Link href={`/staff/members/${p.member_id}`} prefetch={false} className="-my-1.5 block truncate py-1.5 font-medium hover:text-brand">
                      {p.name}
                    </Link>
                    <div className="break-words text-xs text-muted">
                      {fmtDate(p.paid_on)} · {METHOD[p.method] ?? p.method} · {KIND[p.kind] ?? p.kind}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="tabular font-semibold">{fmtMoney(p.amount, cur)}</div>
                    {p.status === "refunded" && <Badge tone="warning">Refunded</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
