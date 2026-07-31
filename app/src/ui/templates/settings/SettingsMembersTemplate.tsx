"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { Pill } from "@ui/atoms/Pill";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { FilterBar } from "@ui/molecules/filter-bar/FilterBar";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * SettingsMembersTemplate — the mock's `#sub-set-members`: search + role
 * chips, the members table with per-row role selects (success toast with
 * Undo), delete via the shared ConfirmModal (with Undo toast), and the
 * invite drawer with inline email validation. Role changes call
 * `onRoleChange` (the container PATCHes the BFF). Invites are real too:
 * `members` already carries pending-invite rows (`status: "invited"`,
 * `src/lib/store/members.ts`'s `PENDING_INVITES_SQL`), `onInvite` POSTs
 * `/api/v1/members/invite` and `onRevokeInvite` DELETEs
 * `/api/v1/members/invitations/{id}` — there is no local invite list left to
 * keep in sync with the server's. Member removal (the trash-can action, a
 * different feature) is still local demo state: the BFF has no delete-member
 * endpoint.
 */
export interface MemberRow {
  id: string;
  name: string;
  title: string;
  email: string | null;
  initials: string;
  role: string;
  type: "person" | "agent";
  status: "active" | "invited";
  lastActive: string;
  you?: boolean;
}

export interface SettingsMembersTemplateProps {
  members: readonly MemberRow[];
  roleOptions: readonly string[];
  /** Fired on every role change (including Undo) — container PATCHes. */
  onRoleChange: (id: string, role: string) => void;
  /**
   * POSTs /api/v1/members/invite. Resolves with an error message on failure
   * (validation, or a conflict like "already invited") so the drawer can show
   * it inline instead of only toasting; resolves with `undefined` on success.
   */
  onInvite: (email: string, role: string) => Promise<string | undefined>;
  /** DELETEs /api/v1/members/invitations/\{id\} — id is the invitation id. */
  onRevokeInvite: (id: string) => void;
  /** Reasons the signed-in role may not administer members; `{}` = it may. */
  gates?: Gates;
}

/** Literal id — this template renders once per page, so it cannot collide. */
const MEMBERS_NOTE = "gate-members-manage";

/*
 * One vocabulary (2026-07-29): these are src/lib/auth/access.ts's role names,
 * the same values `member.role` stores and `can()` reads, not a display-only
 * taxonomy that has to be mapped to them.
 */
const CHIPS = [
  { id: "all", label: "All" },
  { id: "owner", label: "Owners" },
  { id: "steward", label: "Stewards" },
  { id: "contributor", label: "Contributors" },
  { id: "reader", label: "Readers" },
  { id: "agent", label: "Agents" },
];

function MemberCell({ member }: Readonly<{ member: MemberRow }>) {
  return (
    <div className="flex items-center gap-2.5">
      {member.type === "agent" ? (
        <Avatar name={member.initials} variant="ai" size={28} />
      ) : (
        <Avatar name={member.initials} size={28} />
      )}
      <div>
        <b className="font-semibold text-text">
          {member.name}
          {member.you === true && <Pill className="ml-1">you</Pill>}
        </b>
        <span className="block text-xs text-text-subtle">
          {member.title}
          {member.email !== null && ` · ${member.email}`}
        </span>
      </div>
    </div>
  );
}

function matchesFilters(m: MemberRow, chip: string, search: string): boolean {
  const chipOk =
    chip === "all" || (chip === "agent" ? m.type === "agent" : m.role === chip);
  const q = search.trim().toLowerCase();
  const text = `${m.name} ${m.title} ${m.email ?? ""}`.toLowerCase();
  return chipOk && (q === "" || text.includes(q));
}

/** Demo-grade email shape check, regex-free (mirrors the auth surface's). */
const emailShapeOk = (value: string): boolean => {
  const v = value.trim();
  const at = v.indexOf("@");
  const dot = v.lastIndexOf(".");
  return at > 0 && dot > at + 1 && dot < v.length - 2 && !v.includes(" ");
};

/** Hoisted so toast Undo callbacks don't nest functions five deep (sonarjs). */
const without = (ids: readonly string[], id: string): readonly string[] =>
  ids.filter((x) => x !== id);

export function SettingsMembersTemplate({
  members,
  roleOptions,
  onRoleChange,
  onInvite,
  onRevokeInvite,
  gates = {},
}: Readonly<SettingsMembersTemplateProps>) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState("all");
  const [roleOverrides, setRoleOverrides] = useState<Record<string, string>>({});
  const [removedIds, setRemovedIds] = useState<readonly string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<MemberRow>();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("rod.sampera@bellbird");
  const [inviteRole, setInviteRole] = useState("contributor");
  const [inviteError, setInviteError] = useState<string>();
  const [invitePending, setInvitePending] = useState(false);

  const roleOf = (m: MemberRow) => roleOverrides[m.id] ?? m.role;

  /* Mirrors the BFF's last-owner guard (src/lib/store/members.ts's
   * UPDATE_ROLE_SQL) client-side: if only one active member currently holds
   * `owner`, that member can't pick a non-owner role — the server would
   * refuse it anyway, so the select disables the options here instead of
   * letting the request round-trip and fail. */
  const isOwner = (role: string) => role.split(",").includes("owner");
  const ownerCount = members.filter(
    (m) => m.status === "active" && isOwner(roleOf(m)),
  ).length;

  const setRole = (id: string, role: string) => {
    setRoleOverrides((o) => ({ ...o, [id]: role }));
    onRoleChange(id, role);
  };

  const memberGate = gated(gates.members, MEMBERS_NOTE);

  const changeRole = (m: MemberRow, next: string) => {
    // The gate, in fact and not only in label: a `<select>` cannot be made inert
    // by an attribute, so the write is refused here. The value is controlled by
    // `roleOf`, so the dropdown snaps straight back to where it was.
    if (gates.members !== undefined) return;
    const prev = roleOf(m);
    setRole(m.id, next);
    toast("success", `${m.name} is now a ${next}`, {
      actionLabel: "Undo",
      onAction: () => {
        setRole(m.id, prev);
        toast("info", `${m.name} is back to ${prev}.`);
      },
    });
  };

  const removeMember = (m: MemberRow) => {
    setRemovedIds((ids) => [...ids, m.id]);
    toast("success", "Member removed", {
      actionLabel: "Undo",
      onAction: () => {
        setRemovedIds((ids) => without(ids, m.id));
        toast("info", `${m.name} restored.`);
      },
    });
  };

  const revokeInvite = (m: MemberRow) => {
    onRevokeInvite(m.id);
    toast("info", `Invite to ${m.name} revoked.`);
  };

  const sendInvite = () => {
    if (!emailShapeOk(inviteEmail)) {
      setInviteError("That doesn’t look like an email — check for a missing “.coffee”.");
      return;
    }
    const email = inviteEmail.trim();
    setInvitePending(true);
    void onInvite(email, inviteRole).then((error) => {
      setInvitePending(false);
      if (error !== undefined) {
        setInviteError(error);
        return;
      }
      setInviteOpen(false);
      toast("success", `Invite sent to ${email}`);
    });
  };

  const rows = members.filter(
    (m) => !removedIds.includes(m.id) && matchesFilters(m, chip, search),
  );

  const columns: DataTableColumn<MemberRow>[] = [
    { id: "member", header: "Member", render: (m) => <MemberCell member={m} /> },
    {
      id: "role",
      header: "Role",
      width: "160px",
      render: (m) =>
        m.type === "agent" || m.status === "invited" ? (
          <Pill className="text-xs">{m.type === "agent" ? m.role : roleOf(m)}</Pill>
        ) : (
          <Select
            aria-label={`Role of ${m.name}`}
            title={
              m.you === true && ownerCount <= 1 && isOwner(roleOf(m))
                ? "You're the only Owner — demote another Owner first."
                : undefined
            }
            {...memberGate}
            value={roleOf(m)}
            onChange={(e) => {
              changeRole(m, e.target.value);
            }}
          >
            {/* The member's CURRENT role first, so the bootstrap grant
                "owner,steward" — real, but not assignable — still displays. */}
            {[...new Set([roleOf(m), ...roleOptions])].map((r) => (
              <option
                key={r}
                disabled={
                  m.you === true &&
                  ownerCount <= 1 &&
                  isOwner(roleOf(m)) &&
                  r !== roleOf(m)
                }
              >
                {r}
              </option>
            ))}
          </Select>
        ),
    },
    {
      id: "status",
      header: "Status",
      width: "110px",
      render: (m) => (
        <Pill variant={m.status === "active" ? "published" : "draft"}>{m.status}</Pill>
      ),
    },
    {
      id: "last-active",
      header: "Last active",
      width: "130px",
      render: (m) => <span className="font-mono text-[12.5px]">{m.lastActive}</span>,
    },
    {
      id: "actions",
      width: "60px",
      render: (m) => {
        if (m.status === "invited")
          return (
            <IconButton
              size="sm"
              aria-label={`Revoke invite for ${m.name}`}
              {...memberGate}
              onClick={() => {
                revokeInvite(m);
              }}
            >
              <Icon name="x" size={13} />
            </IconButton>
          );
        if (m.you === true || m.type === "agent") return null;
        return (
          <IconButton
            size="sm"
            aria-label={`Remove ${m.name}`}
            {...memberGate}
            onClick={() => {
              setPendingDelete(m);
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M10 11v6M14 11v6" />
            </svg>
          </IconButton>
        );
      },
    },
  ];

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[1000px]">
        <div className="flex items-start justify-between gap-4">
          <PageHeader
            eyebrow="Settings"
            title="Members"
            sub="Who's in the workspace and what they can do."
          />
          <div className="flex max-w-[320px] flex-none flex-col items-end gap-2">
            <Button
              className="h-8 flex-none"
              {...memberGate}
              onClick={() => {
                setInviteError(undefined);
                setInviteOpen(true);
              }}
            >
              <Icon name="user" size={13} />
              Invite member
            </Button>
            {/* One visible reason per surface; every gated member control on
                the page points its aria-describedby here. */}
            <PermissionNote
              id={MEMBERS_NOTE}
              reason={gates.members}
              className="text-right"
            />
          </div>
        </div>
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search members…"
          searchLabel="Search members"
          chips={CHIPS.map((c) => ({
            id: c.id,
            label: c.label,
            active: chip === c.id,
            dimmed: chip !== c.id,
          }))}
          onChipToggle={setChip}
        />
        <DataTable
          label="Workspace members"
          columns={columns}
          rows={rows}
          rowKey={(m) => m.id}
          empty="No members match."
        />
      </div>

      <ConfirmModal
        open={pendingDelete !== undefined}
        title={`Remove ${pendingDelete?.name ?? "member"}?`}
        body={`${pendingDelete?.name ?? "They"} loses access immediately. Their past activity stays in the audit trail.`}
        confirmLabel="Remove"
        onConfirm={() => {
          if (pendingDelete !== undefined) removeMember(pendingDelete);
        }}
        onClose={() => {
          setPendingDelete(undefined);
        }}
      />

      <Drawer
        open={inviteOpen}
        title="Invite a member"
        icon={
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
            <Icon name="user" size={15} />
          </span>
        }
        onClose={() => {
          setInviteOpen(false);
        }}
        footer={
          <>
            <Button
              variant="line"
              size="md"
              onClick={() => {
                setInviteOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="gradient"
              size="md"
              disabled={invitePending}
              onClick={sendInvite}
            >
              {invitePending ? "Sending…" : "Send invite"}
            </Button>
          </>
        }
      >
        <p className="mb-3.5 text-md leading-[1.55] text-text-muted">
          They get an email with a join link. The invite shows as pending until they
          accept.
        </p>
        <TextInput
          label="Email *"
          placeholder="name@bellbird.coffee"
          value={inviteEmail}
          error={inviteError}
          onChange={(e) => {
            setInviteEmail(e.target.value);
            setInviteError(undefined);
          }}
        />
        <Select
          label="Role"
          className="mt-3"
          value={inviteRole}
          helperText="Modellers edit the model · Reviewers approve proposals · Admins run the workspace."
          onChange={(e) => {
            setInviteRole(e.target.value);
          }}
        >
          {roleOptions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </Select>
      </Drawer>
    </main>
  );
}
