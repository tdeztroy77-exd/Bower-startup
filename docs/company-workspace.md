# The Company workspace

Bower's company section turns an owner-only shell into a real team
workspace: a directory of people, a team calendar, live presence, and
notifications — all scoped to one company.

- **Directory** — `/dashboard/company`
- **Allocation** — `/dashboard/company/allocation`
- **Chat** — `/dashboard/company/chat`
- **Calendar** — `/dashboard/company/calendar`
- **Invitation acceptance** — `/auth/accept-invite?token=…`

---

## What is in it

### The directory

Every active member of the company can open it — not just the owner.
That was the point of the rebuild: a company directory that only the
owner can read is not a directory.

Each person is a **row**, not a card: a 36px circular avatar, a presence
dot, their name, their job title, a department chip and their role. The
whole row opens a profile sheet with their contact details, their local
company time and — for admins — the controls to change their role or
remove them.

The list is searchable, filterable by role, status and department, and
windowed above 100 people so a large directory still scrolls at 60fps.

### Invitations

Inviting is a real workflow now, not a row insert.

1. An admin or manager sends an invitation from the **Invite** button.
2. The invitee gets a link. The link carries a 32-byte random token;
   only its SHA-256 hash is stored.
3. They open the link, set a name, a password and a department.
4. They join. The token is spent — a second attempt is rejected.
5. The inviter is notified that they joined.

Invitations expire after seven days and can be revoked. Nobody appears
in the directory until they have accepted.

### Presence

Live, over Supabase Realtime — a member sees who is online right now,
and a tab that is hidden shows as *away*. The database keeps a
last-seen snapshot as a fallback so someone who closed their laptop
still shows a sensible "last seen".

### The calendar

A team agenda, not a month grid. A grid is good for one person's
appointments and useless for a team; what a manager needs on Monday
morning is "who am I seeing today, in what order".

Meetings, viewings, inspections, holidays and focus blocks. Events are
visible to everyone unless they are marked private. Adding an event
notifies the team in real time.

### Chat

The conversation. `/dashboard/company/chat` is the fourth tab of the
workspace — People, Allocation, Chat, Calendar.

A **channel** is one conversation, and there are two kinds: a *company*
channel, which is a room the company has (every new workspace starts with
General, Maintenance and Finance), and a *landlord* channel, which is the
room that belongs to one landlord on the register. The landlord channels
are created by a database trigger, not by the app, because a landlord can
arrive through a route, an import or a backfill and the channel has to
exist every time. When the landlord goes, the channel is archived rather
than deleted — the conversation outlives the landlord.

A **message** is a row: avatar, name, time, text. Not bubbles. A wall of
bubbles turns a working conversation into a wall of decoration.

- **Mentions notify.** Write `@ada` and Ada gets a notification that
  reads as a sentence — *Ada mentioned you in Kilimani Court* — with Ada
  in the actor's weight. The mention is resolved **by the server** from
  the text: the client never sends a member id, because a client that
  could would be able to mention anybody. A name that matches more than
  one member mentions nobody; notifying the wrong Ada about a maintenance
  problem is worse than not notifying Ada at all.
- **Unread is derived**, never counted. Each member has a read cursor per
  channel and the badge is the number of messages after it, so there is no
  counter to keep in step and no badge that can get stuck.
- **A message can be edited and removed by its author**, and removed by
  an admin. Removing is a soft delete: the row stays and the conversation
  shows *message removed*. In a property dispute an erasure is worse than
  a blank.
- **Editing does not re-resolve mentions.** A mention is a moment, not a
  standing invitation.
- **Live updates** come over Supabase Realtime on one subscription for
  the whole company, so a message that arrives in a channel you are not
  reading still moves its badge. If the subscription cannot open, the
  surface says *live updates off* and keeps working.

**Not in this build:** threads, attachments and direct messages. A
message is in a channel and that is all.

### Notifications

Company notifications land in the existing Bower notification store,
tagged with the company. The bell in the company header shows the
company feed; the workspace bell in the top bar still shows everything,
so nothing is hidden by being on the wrong page.

### Profiles

A person has two records and they are kept in step.

`user_profiles` is the **personal** record: full name, photo, phone,
job title. It is the person's own to edit, from *My profile* in the
avatar menu or from *Edit my details* inside their own row.

`team_members` is the **company** record: role, department, status. It
belongs to the company. An admin edits it from a member's sheet; a
member cannot edit their own, and a database trigger rejects the
attempt even if a request reaches it by another path.

The two are joined on `user_id`. A photo uploaded in the profile sheet
shows on the person's directory row.

### The invitation email

Supabase Auth owns the account and the session — it sends the
confirmation, recovery and magic-link emails. The **invitation** email
is different and is sent by Resend, because it has to carry a
hashed, single-use, expiring company token that Supabase's own
templates cannot carry.

The flow:

1. An admin invites someone. The invitation row is created with a
   hashed token — the raw token is never stored and never returned by
   an API.
2. `lib/email/send.ts` posts the message to Resend. The body is
   `lib/email/templates.ts`: a table-based, inline-styled HTML email
   with a plain-text alternative, an ink header, and the acceptance
   link as both a button and a fallback URL.
3. The invitee opens the link. If they have no account yet, they sign
   up first; the invitation is remembered across the signup.
4. `POST /api/invitations/accept` verifies the token, and one atomic
   SQL function — `accept_company_invitation`, `FOR UPDATE`, so it
   cannot run twice — creates the membership.

**If `RESEND_API_KEY` is not set**, the send is skipped and the link is
written to the server log. The invitation still exists and can still be
redeemed; a missing key must never lose an invitation.

Supabase's own SMTP needs to move to a custom provider for production
— the default relay is capped at about 2 emails an hour. See
`BLOCKED.md` B10.

### The design system

**Nocturne**: pine ink, lime, mint, on a warm cream canvas. The full
reference is in [`design-system.md`](./design-system.md); the short
version:

- **Deep forest** (`--brand-ink`, `#0E3B2C`) is the structural surface:
  the company band, the email header, the footer, the sign-in panel. It
  is the only place the palette goes dark.
- **Forest** (`--primary`, `#17624A`) is the brand: primary actions,
  links, icons, progress fills and chart bars. It is dark, so it can be
  all five at once.
- **Clay** (`--clay`, `#B5764A`) is the one warm accent — the wordmark's
  full stop, a band on the public site, a marker behind one word.
- **Live green** (`--live`, `#2C7A57`) is presence. Green means someone
  is here right now.
- Each department takes one hue, each event type takes one hue, and
  each notification type has its own icon and severity rail.
- Motion is native CSS: `ease-expo` for arrivals, `ease-spring` for
  responses, and named entrance classes (`anim-row-in`, `anim-bloom`,
  `anim-notify-in`). `prefers-reduced-motion` is honoured globally.

The rule behind all of it: in a list, colour has to mean something, or
it is just noise. And because the primary is dark, there is no second
rule about where it may and may not be used.

---

## Who can do what

| Action | Owner | Admin / Manager | Agent | Accountant | Viewer |
|---|---|---|---|---|---|
| Read the directory | yes | yes | yes | yes | yes |
| Read the calendar | yes | yes | yes | yes | yes |
| Read presence | yes | yes | yes | yes | yes |
| Read own notifications | yes | yes | yes | yes | yes |
| Invite members | yes | yes | no | no | no |
| Revoke an invitation | yes | yes | no | no | no |
| Change a role or department | yes | yes (not self) | no | no | no |
| Remove a member | yes | yes (not self) | no | no | no |
| Create an event | yes | yes | yes | no | no |
| Edit or delete own event | yes | yes | yes | no | no |
| Edit or delete anyone's event | yes | yes | no | no | no |

Two things never happen: the owner cannot be demoted or removed, and
nobody can change their own role. Both would let one person quietly
lock the company out of its own admin screen.

The matrix lives in one place — `lib/company/permissions.ts` — and the
API, the UI and the tests all read from it.

---

## Staging checklist

Run through this on staging before it goes to production. The
migration must be applied first — see `BLOCKED.md` B1.

**Setup**

- [ ] Apply `supabase-setup/26-company-directory.sql`
- [ ] `select company_role('<company-id>'::uuid, auth.uid())` returns your role
- [ ] `select public.is_company_member('<company-id>'::uuid, auth.uid())` returns `true`

**Directory**

- [ ] Sign in as a plain member (not the owner) → the directory loads with the whole team
- [ ] The owner appears in the directory, first
- [ ] Search by name, email and job title
- [ ] Filter by department, role and status
- [ ] Click a row → the profile sheet opens with their details
- [ ] The presence dot shows you as online, and your colleague when they are on the same page

**Invitations**

- [ ] As an admin: **Invite** → an invitation is created with status `pending`
- [ ] `select status, expires_at from company_invitations` — the row is pending, and it has a `token_hash`, not a token
- [ ] Open the link from the server log → the accept form shows the company name
- [ ] Accept with a name, password and department → you are signed in and land on the directory
- [ ] The team now shows the new member
- [ ] The inviter has an `invite_accepted` notification
- [ ] Open the same link again → refused ("already been used")
- [ ] Revoke a pending invitation → it can no longer be accepted

**Calendar**

- [ ] As an agent: **Add event** → it appears in today's agenda
- [ ] Another member sees it without refreshing
- [ ] Their bell shows the new-event notification
- [ ] As a viewer: the **Add event** button is not there, and `POST /api/company/events` returns 403
- [ ] Move to the next month → the agenda changes
- [ ] An event that ends before it starts is refused

**Isolation — the important one**

- [ ] Sign in as Company A's member. Open Company B's member id directly in
      `GET /api/company/members/<id>` → **404**, not 403 and not 200
- [ ] `PATCH` and `DELETE` on that same id → **404**, and Company B's record is unchanged
- [ ] `GET /api/company/events` as Company A's member → only Company A's events
- [ ] The landlords panel is visible to owners and managers, and not to plain members

**Production**

- [ ] Apply the migration to production
- [ ] Repeat the invitation flow once, end to end, with a real person
- [ ] Enable it for the team

---

## API

Every route uses `withAuth` and resolves the caller's company before it
touches anything. Responses are bare keys — never wrapped in `data`.

| Route | Method | Who | Returns |
|---|---|---|---|
| `/api/company` | GET | any member | `{ workspace: { company, team, landlords, member } }` |
| `/api/company` | POST | admin | `410` — moved to the invitations endpoint |
| `/api/company/members` | GET | any member | `{ members, next_cursor }` |
| `/api/company/members/[id]` | GET | any member | `{ member }` |
| `/api/company/members/[id]` | PATCH | admin | `{ member }` |
| `/api/company/members/[id]` | DELETE | admin | `{ ok, member }` — a soft remove |
| `/api/company/invitations` | GET | admin | `{ invitations }` |
| `/api/company/invitations` | POST | admin | `{ ok, invitation, email }` |
| `/api/company/invitations/[id]` | DELETE | admin | `{ ok, invitation }` — revokes |
| `/api/invitations/accept` | POST | public | `{ ok, company_slug, company_name }` |
| `/api/company/presence` | GET | any member | `{ presence }` |
| `/api/company/presence/heartbeat` | POST | any member | `{ ok, status }` |
| `/api/company/events` | GET | any member | `{ events }` |
| `/api/company/events` | POST | admin, manager, agent | `{ event }` |
| `/api/company/events/[id]` | PATCH | creator, admin | `{ event }` |
| `/api/company/events/[id]` | DELETE | creator, admin | `{ ok }` |
| `/api/company/notifications` | GET | any member | `{ notifications, unread }` |
| `/api/company/notifications/[id]/read` | PATCH | own row | `{ ok, notification }` |
| `/api/company/notifications/read-all` | PATCH | own rows | `{ ok }` |
| `/api/company/channels` | GET | any member | `{ channels, unread }` |
| `/api/company/channels` | POST | admin, manager | `{ channel }` |
| `/api/company/channels/[id]` | GET | any member | `{ channel, messages, has_more }` |
| `/api/company/channels/[id]` | PATCH | admin, manager | `{ channel }` — rename, archive |
| `/api/company/channels/[id]` | DELETE | admin | `{ ok }` — a company channel only |
| `/api/company/channels/[id]/messages` | POST | non-viewer | `{ message }` |
| `/api/company/channels/[id]/messages/[messageId]` | PATCH | author | `{ message }` |
| `/api/company/channels/[id]/messages/[messageId]` | DELETE | author, admin | `{ ok }` — a soft delete |
| `/api/company/channels/[id]/read` | POST | any member | `{ ok, last_read_at }` |

A raw invitation token is never returned by an API and never appears in
a response body.

---

## Where things live

| File | What |
|---|---|
| `lib/company/types.ts` | Every shared type |
| `lib/company/permissions.ts` | The permission matrix |
| `lib/company/auth.ts` | `requireCompanyMember`, `requireCompanyOwner` |
| `lib/company/directory.ts` | The directory query, shared by the API and the page |
| `lib/company/invitations.ts` | Token helpers and the invitation state machine |
| `lib/company/notify.ts` | The one notification writer |
| `lib/company/chat.ts` | The pure chat policy: unread, day grouping, slugs, who may post |
| `lib/company/mentions.ts` | `@name` resolution — server side, never the client |
| `lib/company/chat-store.ts` | The chat queries, shared by the API and the page |
| `supabase-setup/26-company-directory.sql` | Schema, RLS and the acceptance function |
| `supabase-setup/28-company-chat.sql` | Channels, messages, read cursors, the landlord trigger |
| `components/company/` | The directory, the calendar, presence, the bell, the chat |
| `tests/company/` | authz, isolation, invitations, events, chat |

`DECISIONS.md` records every choice that differs from the build brief,
and why. `BLOCKED.md` records what is not done yet.
