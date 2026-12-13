import { DEFAULT_INVITE_MESSAGE } from "@backend/group-text";
import { Field, inputCls } from "./ui";

/** The boxes of the "New group" and "Edit group" forms. */
export function GroupFields({
  group,
}: {
  group?: { name: string; description: string | null; wa_link: string | null; invite_message: string | null };
}) {
  return (
    <>
      <Field label="Group name">
        <input name="name" required minLength={2} maxLength={60} defaultValue={group?.name ?? ""} placeholder="e.g. Morning batch" className={inputCls} />
      </Field>
      <Field label="Short note (optional)">
        <input name="description" maxLength={200} defaultValue={group?.description ?? ""} placeholder="e.g. 6 to 8 am regulars" className={inputCls} />
      </Field>
      <Field
        label="WhatsApp group invite link (optional)"
        hint="In WhatsApp: open the group, tap Group info, then Invite via link, then Copy link. Paste it here."
      >
        <input
          name="wa_link"
          inputMode="url"
          autoComplete="off"
          maxLength={200}
          defaultValue={group?.wa_link ?? ""}
          placeholder="https://chat.whatsapp.com/…"
          className={inputCls}
        />
      </Field>
      <Field
        label="Invite message (optional)"
        hint="Leave empty to use the standard message. You can use {first_name}, {name}, {group}, {club} and {link}. Keep {link} in."
      >
        <textarea
          name="invite_message"
          rows={3}
          maxLength={500}
          defaultValue={group?.invite_message ?? ""}
          placeholder={DEFAULT_INVITE_MESSAGE}
          className={inputCls}
        />
      </Field>
    </>
  );
}
