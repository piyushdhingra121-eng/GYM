import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { getContext } from "@backend/auth";
import { q1 } from "@backend/db";
import { STALE_MS } from "@backend/group-invites";
import { loadGroup, loadGroupLinks } from "@backend/groups";
import { groupSending } from "@backend/messaging";
import { loadMembers } from "@backend/queries";
import { fmtStampDay, todayStr } from "@backend/time";
import { can } from "@backend/types";
import { removeGroup, saveGroup } from "@backend/actions/groups";
import { ActionForm, ConfirmButton, DialogButton } from "@/components/client";
import { GroupFields } from "@/components/group-fields";
import { GroupPanel, type Candidate, type GroupMemberRow, type SendSetup } from "@/components/group-parts";
import { BackLink, PageHeader } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const groupId = Number(id);
  if (!Number.isInteger(groupId)) return { title: "Group" };
  const { club } = await getContext();
  const row = await q1<{ name: string }>("SELECT name FROM member_groups WHERE id = ? AND club_id = ?", [groupId, club.id]);
  return { title: row?.name ?? "Group" };
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const groupId = Number(id);
  if (!Number.isInteger(groupId) || groupId < 1) notFound();

  const { user, club } = await getContext();
  const group = await loadGroup(club.id, groupId);
  if (!group) notFound();

  const today = todayStr(club.timezone);
  const [links, members] = await Promise.all([loadGroupLinks(groupId), loadMembers(club.id, today)]);
  const byId = new Map(members.map((m) => [m.id, m]));
  const inGroup = new Set(links.map((l) => l.member_id));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

  // A "sending" that has been going on for a long time was lost (the server stopped), so it counts as not sent.
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const stateOf = (l: (typeof links)[number]): GroupMemberRow["state"] =>
    l.invite_state === "failed" ? "failed" : l.invite_state === "sending" && (l.invite_try_at ?? "") >= staleBefore ? "sending" : null;

  const rows: GroupMemberRow[] = links
    .flatMap((l) => {
      const m = byId.get(l.member_id);
      if (!m) return [];
      return [
        {
          id: m.id,
          name: m.name,
          memberNo: m.member_no,
          photoV: m.photo_v,
          phone: m.phone,
          whatsapp: m.whatsapp,
          sent: l.invited_at ? fmtStampDay(l.invited_at, club.timezone) : null,
          via: l.invited_at ? (l.invite_via === "auto" ? ("auto" as const) : ("manual" as const)) : null,
          state: stateOf(l),
          error: l.invite_state === "failed" ? l.invite_error : null,
          joined: l.joined_at ? fmtStampDay(l.joined_at, club.timezone) : null,
        },
      ];
    })
    .sort(byName);

  const candidates: Candidate[] = members
    .filter((m) => !inGroup.has(m.id))
    .map((m) => ({ id: m.id, name: m.name, memberNo: m.member_no, photoV: m.photo_v, phone: m.phone }))
    .sort(byName);

  const manager = can(user.role, "settings");
  // Can the website send the link itself? (Only with a real messaging account: see the README.) Otherwise the staff send it by hand.
  const setup = groupSending();
  const send: SendSetup = setup.ok
    ? {
        mode: "auto",
        label: setup.info.label,
        channel: setup.info.channel,
        template: setup.template,
        problem: null,
        needsTemplate: false,
        canBulk: manager,
      }
    : {
        mode: "manual",
        label: "",
        channel: "whatsapp",
        template: false,
        // What is missing in the settings is for owners and managers; the rest of the staff only need to know it is by hand.
        problem: manager ? setup.problem : null,
        needsTemplate: !!setup.needsTemplate,
        canBulk: manager,
      };
  const editForm = (
    <ActionForm action={saveGroup.bind(null, group.id)} submitLabel="Save changes">
      <GroupFields group={group} />
    </ActionForm>
  );

  return (
    <>
      <BackLink href="/staff/groups" label="Groups" />
      <PageHeader
        title={group.name}
        subtitle={group.description ?? undefined}
        actions={
          <>
            <DialogButton
              label={
                <>
                  <Pencil className="size-4" /> Edit
                </>
              }
              title="Edit group"
            >
              {editForm}
            </DialogButton>
            {manager && (
              <form action={removeGroup.bind(null, group.id)}>
                <ConfirmButton size="md" confirmText="Tap again to delete">
                  Delete group
                </ConfirmButton>
              </form>
            )}
          </>
        }
      />

      <GroupPanel
        group={{ id: group.id, name: group.name, link: group.wa_link, inviteMessage: group.invite_message }}
        clubName={club.name}
        cc={club.country_code}
        rows={rows}
        candidates={candidates}
        send={send}
        setupButton={
          <DialogButton
            variant="primary"
            label={
              <>
                <Pencil className="size-4" /> Add the invite link
              </>
            }
            title="Add the invite link"
          >
            {editForm}
          </DialogButton>
        }
      />

      {manager && (
        <p className="mt-4 text-sm text-muted">
          Deleting a group only removes this list. Your members and the WhatsApp group itself are not touched.
        </p>
      )}
    </>
  );
}
