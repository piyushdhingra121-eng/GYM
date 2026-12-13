import Link from "next/link";
import { Plus, UsersRound } from "lucide-react";
import { getContext } from "@backend/auth";
import { loadGroups } from "@backend/groups";
import { saveGroup } from "@backend/actions/groups";
import { ActionForm, DialogButton } from "@/components/client";
import { GroupFields } from "@/components/group-fields";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Groups" };

export default async function GroupsPage() {
  const { club } = await getContext();
  const groups = await loadGroups(club.id);

  return (
    <>
      <PageHeader
        title="Groups"
        subtitle="Batches, challenges and teams. Tick people on the Members list to add them, then send them your WhatsApp group’s link."
        actions={
          <DialogButton
            variant="primary"
            label={
              <>
                <Plus className="size-5" /> New group
              </>
            }
            title="New group"
          >
            <ActionForm action={saveGroup.bind(null, null)} submitLabel="Create group">
              <GroupFields />
            </ActionForm>
          </DialogButton>
        }
      />

      {groups.length === 0 ? (
        <Card>
          <EmptyState title="No groups yet">
            Create a group, then open Members, tick the people you want and add them. After that you can send each of them your
            WhatsApp group’s link.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={`/staff/groups/${g.id}`}
              className="block min-w-0 rounded-2xl border border-border bg-surface p-4 transition hover:border-brand/50 hover:shadow-sm sm:p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">{g.name}</h2>
                  {g.description && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{g.description}</p>}
                </div>
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                  <UsersRound className="size-5" />
                </span>
              </div>
              <div className="tabular mt-3 text-3xl font-bold tracking-tight">{g.members}</div>
              <div className="text-sm text-muted">{g.members === 1 ? "member" : "members"}</div>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {g.wa_link ? <Badge tone="success">WhatsApp link added</Badge> : <Badge>No WhatsApp link yet</Badge>}
                {g.wa_link && g.members > 0 && (
                  <span className="text-xs text-muted">
                    {g.invited} sent the link · {g.joined} joined
                  </span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
