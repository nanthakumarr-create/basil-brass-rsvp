create table if not exists public.bb_events (
  id uuid primary key default gen_random_uuid(),
  event_code text not null,
  event_name text,
  venue_capacity int not null,
  host_email text not null,
  reminder_gap_minutes numeric not null,
  rsvp_window_minutes numeric not null,
  first_email_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null default 'collecting',
  closed_at timestamptz,
  clock_offset_ms bigint not null default 0,
  version int not null default 0,
  settings jsonb not null default '{}'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  summary jsonb,
  source_filename text,
  created_at timestamptz not null default now()
);
create index if not exists bb_events_code_idx on public.bb_events (event_code, created_at desc);
create index if not exists bb_events_open_idx on public.bb_events (status) where status = 'collecting';

create table if not exists public.bb_guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.bb_events(id) on delete cascade,
  row_no int not null,
  guest_id text not null,
  name text,
  email text not null,
  vip boolean not null default false,
  rsvp text not null default 'pending',
  plus_ones int not null default 0,
  dietary text[] not null default '{}',
  replied_at timestamptz,
  last_reply_at timestamptz,
  reminders_sent int not null default 0,
  last_reminder_at timestamptz,
  clarification_sent boolean not null default false,
  clarification_sent_at timestamptz,
  opted_out boolean not null default false,
  final_status text,
  final_count int,
  escalated boolean not null default false,
  waitlist_notified boolean not null default false,
  unique (event_id, guest_id)
);
create index if not exists bb_guests_event_idx on public.bb_guests (event_id);
create index if not exists bb_guests_email_idx on public.bb_guests (lower(email));

create table if not exists public.bb_replies (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.bb_events(id) on delete cascade,
  guest_uuid uuid references public.bb_guests(id) on delete cascade,
  guest_id text,
  received_at timestamptz not null default now(),
  channel text not null,
  from_email text,
  raw_text text,
  classification jsonb,
  classifier text,
  applied_as text,
  note text
);
create index if not exists bb_replies_event_idx on public.bb_replies (event_id, received_at);

create table if not exists public.bb_outbox (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  event_id uuid references public.bb_events(id) on delete cascade,
  guest_uuid uuid references public.bb_guests(id) on delete cascade,
  guest_id text,
  kind text not null,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  virtual_at timestamptz,
  delivery text not null default 'logged',
  delivered_to text,
  provider_id text,
  error text
);
create index if not exists bb_outbox_event_idx on public.bb_outbox (event_id, seq);
create index if not exists bb_outbox_seq_idx on public.bb_outbox (seq desc);

create table if not exists public.bb_uploads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  filename text,
  ok boolean not null,
  event_id uuid references public.bb_events(id) on delete set null,
  event_code text,
  host_email text,
  errors jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb
);
create index if not exists bb_uploads_created_idx on public.bb_uploads (created_at desc);

alter table public.bb_events enable row level security;
alter table public.bb_guests enable row level security;
alter table public.bb_replies enable row level security;
alter table public.bb_outbox enable row level security;
alter table public.bb_uploads enable row level security;

-- Atomic commit of one engine step, guarded by optimistic version check.
create or replace function public.bb_commit(
  p_event_id uuid, p_expected_version int, p_event jsonb,
  p_guests jsonb, p_outbox jsonb, p_replies jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  update bb_events e set
    status = coalesce(p_event->>'status', e.status),
    closed_at = (p_event->>'closed_at')::timestamptz,
    clock_offset_ms = coalesce((p_event->>'clock_offset_ms')::bigint, e.clock_offset_ms),
    summary = p_event->'summary',
    version = e.version + 1
  where e.id = p_event_id and e.version = p_expected_version;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;

  update bb_guests g set
    rsvp = x.rsvp, plus_ones = x.plus_ones, dietary = x.dietary,
    replied_at = x.replied_at, last_reply_at = x.last_reply_at,
    reminders_sent = x.reminders_sent, last_reminder_at = x.last_reminder_at,
    clarification_sent = x.clarification_sent, clarification_sent_at = x.clarification_sent_at,
    opted_out = x.opted_out, final_status = x.final_status, final_count = x.final_count,
    escalated = x.escalated, waitlist_notified = x.waitlist_notified
  from jsonb_populate_recordset(null::bb_guests, coalesce(p_guests,'[]'::jsonb)) x
  where g.id = x.id and g.event_id = p_event_id;

  insert into bb_outbox (id, event_id, guest_uuid, guest_id, kind, to_email, subject, body, virtual_at)
  select coalesce(x.id, gen_random_uuid()), p_event_id, x.guest_uuid, x.guest_id, x.kind, x.to_email, x.subject, x.body, x.virtual_at
  from jsonb_to_recordset(coalesce(p_outbox,'[]'::jsonb))
    as x(id uuid, guest_uuid uuid, guest_id text, kind text, to_email text, subject text, body text, virtual_at timestamptz)
  order by x.virtual_at nulls first;

  insert into bb_replies (event_id, guest_uuid, guest_id, received_at, channel, from_email, raw_text, classification, classifier, applied_as, note)
  select p_event_id, x.guest_uuid, x.guest_id, coalesce(x.received_at, now()), x.channel, x.from_email, x.raw_text, x.classification, x.classifier, x.applied_as, x.note
  from jsonb_to_recordset(coalesce(p_replies,'[]'::jsonb))
    as x(guest_uuid uuid, guest_id text, received_at timestamptz, channel text, from_email text, raw_text text, classification jsonb, classifier text, applied_as text, note text);

  return true;
end $$;
revoke all on function public.bb_commit(uuid,int,jsonb,jsonb,jsonb,jsonb) from public, anon, authenticated;
