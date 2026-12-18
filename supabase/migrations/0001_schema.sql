-- SlotPay POS lives in its own schemas, next to another app in the same Supabase project.
-- Money is always whole rupiah in bigint: there are no cents to round and no floating point to drift.

create extension if not exists btree_gist with schema extensions;

create schema slotpay;
create schema slotpay_private;

create type slotpay.member_role        as enum ('OWNER', 'CASHIER');
create type slotpay.booking_status     as enum ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED');
create type slotpay.booking_source     as enum ('ONLINE', 'WALK_IN');
create type slotpay.payment_method     as enum ('MIDTRANS_SNAP', 'CASH');
create type slotpay.transaction_status as enum ('PENDING', 'SETTLEMENT', 'EXPIRE', 'CANCEL');
create type slotpay.payout_status      as enum ('UNPAID', 'PAID_OUT');

create table slotpay.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null check (char_length(full_name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table slotpay.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 80),
  -- The public booking page lives at /{slug}/book, so a slug may not take the name of an app page.
  slug          text not null unique check (
    slug ~ '^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$'
    and slug not in ('api', 'auth', 'login', 'signup', 'logout', 'dashboard', 'demo', 'book', 'pay', 'admin', 'settings', 'static', 'public')),
  -- Restrict: an account with money history is never removed by accident.
  owner_id      uuid not null references slotpay.profiles (id) on delete restrict,
  is_demo       boolean not null default false,
  demo_reset_at timestamptz,
  created_at    timestamptz not null default now()
);
create unique index organizations_one_demo on slotpay.organizations (is_demo) where is_demo;

create table slotpay.branches (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references slotpay.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 2 and 60),
  slug            text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 48),
  address         text not null default '' check (char_length(address) <= 200),
  timezone        text not null default 'Asia/Jakarta' check (timezone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  open_time       time not null default '09:00',
  close_time      time not null default '21:00',
  created_at      timestamptz not null default now(),
  check (open_time < close_time),
  unique (organization_id, slug),
  -- Lets other tables point at (branch, organization) together, so a row can never mix two tenants.
  unique (id, organization_id)
);

create table slotpay.organization_members (
  organization_id uuid not null references slotpay.organizations (id) on delete cascade,
  user_id         uuid not null references slotpay.profiles (id) on delete cascade,
  role            slotpay.member_role not null,
  -- A cashier works at one branch. An owner sees every branch.
  branch_id       uuid,
  created_at      timestamptz not null default now(),
  primary key (organization_id, user_id),
  foreign key (branch_id, organization_id) references slotpay.branches (id, organization_id),
  check ((role = 'CASHIER') = (branch_id is not null))
);
create index organization_members_user on slotpay.organization_members (user_id);

create table slotpay.staff_members (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references slotpay.organizations (id) on delete cascade,
  branch_id          uuid not null,
  user_id            uuid references slotpay.profiles (id) on delete set null,
  name               text not null check (char_length(name) between 2 and 60),
  role_title         text not null default 'Barber' check (char_length(role_title) between 2 and 40),
  -- Empty means: use the rate of the service.
  commission_percent smallint check (commission_percent between 0 and 100),
  -- ISO days, 1 is Monday.
  working_days       smallint[] not null default '{1,2,3,4,5,6}'
                     check (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(working_days) between 1 and 7),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  foreign key (branch_id, organization_id) references slotpay.branches (id, organization_id),
  unique (id, organization_id),
  unique (organization_id, user_id)
);

create table slotpay.services (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references slotpay.organizations (id) on delete cascade,
  name               text not null check (char_length(name) between 2 and 80),
  description        text not null default '' check (char_length(description) <= 300),
  duration_minutes   integer not null check (duration_minutes between 15 and 480 and duration_minutes % 15 = 0),
  price_idr          bigint not null check (price_idr between 0 and 100000000),
  commission_percent smallint not null check (commission_percent between 0 and 100),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  unique (id, organization_id)
);

create table slotpay.bookings (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references slotpay.organizations (id) on delete cascade,
  branch_id       uuid not null,
  service_id      uuid not null,
  staff_id        uuid not null,
  customer_name   text not null check (char_length(customer_name) between 2 and 80),
  customer_phone  text check (customer_phone ~ '^\+?[0-9]{8,15}$'),
  customer_email  text check (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(customer_email) <= 254),
  start_time      timestamptz not null,
  end_time        timestamptz not null,
  status          slotpay.booking_status not null,
  source          slotpay.booking_source not null,
  -- Until when an unpaid online booking holds its slot.
  expires_at      timestamptz,
  created_at      timestamptz not null default now(),
  check (end_time > start_time and end_time - start_time <= interval '8 hours'),
  check (status <> 'PENDING_PAYMENT' or expires_at is not null),
  -- An online customer must leave a way to be reached. A walk-in is standing at the counter.
  check (source = 'WALK_IN' or customer_phone is not null or customer_email is not null),
  foreign key (branch_id, organization_id)  references slotpay.branches (id, organization_id),
  foreign key (service_id, organization_id) references slotpay.services (id, organization_id),
  foreign key (staff_id, organization_id)   references slotpay.staff_members (id, organization_id),
  unique (id, organization_id),
  -- The heart of the system. Two bookings that hold a slot can never overlap for the same person, whatever the
  -- application does: PostgreSQL checks it on every insert and update, also when two requests arrive together.
  -- Ranges are [start, end), so 10:00-10:30 and 10:30-11:00 fit side by side.
  constraint bookings_no_overlap exclude using gist (staff_id with =, tstzrange(start_time, end_time) with &&)
    where (status in ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED'))
);
create index bookings_branch_time on slotpay.bookings (branch_id, start_time);
create index bookings_open_holds on slotpay.bookings (expires_at) where status = 'PENDING_PAYMENT';

create table slotpay.transactions (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references slotpay.organizations (id) on delete cascade,
  branch_id         uuid not null,
  booking_id        uuid not null unique,
  midtrans_order_id text unique check (midtrans_order_id ~ '^[A-Za-z0-9._~-]{1,50}$'),
  payment_method    slotpay.payment_method not null,
  gross_amount      bigint not null check (gross_amount between 1 and 100000000),
  status            slotpay.transaction_status not null default 'PENDING',
  snap_token        text,
  paid_at           timestamptz,
  created_at        timestamptz not null default now(),
  check ((status = 'SETTLEMENT') = (paid_at is not null)),
  check (payment_method = 'CASH' or midtrans_order_id is not null),
  foreign key (branch_id, organization_id)  references slotpay.branches (id, organization_id),
  foreign key (booking_id, organization_id) references slotpay.bookings (id, organization_id),
  unique (id, organization_id)
);
create index transactions_branch_paid on slotpay.transactions (branch_id, paid_at);

-- Every Midtrans notification that changed something. Midtrans sends one transaction several times as its status
-- moves on (pending, then settlement), and may repeat each of them. The key is the transaction and its status:
-- a repeat is refused by the unique index, while the next status still gets through.
create table slotpay.webhook_events (
  id                      uuid primary key default gen_random_uuid(),
  provider                text not null default 'MIDTRANS' check (provider = 'MIDTRANS'),
  external_transaction_id text not null,
  transaction_status      text not null,
  order_id                text not null,
  payload                 jsonb not null,
  processed_at            timestamptz not null default now(),
  unique (provider, external_transaction_id, transaction_status)
);
create index webhook_events_order on slotpay.webhook_events (order_id);

create table slotpay.payout_batches (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references slotpay.organizations (id) on delete cascade,
  staff_id        uuid not null,
  total_amount    bigint not null check (total_amount > 0),
  notes           text not null default '' check (char_length(notes) <= 200),
  paid_by         uuid references slotpay.profiles (id) on delete set null,
  paid_at         timestamptz not null default now(),
  foreign key (staff_id, organization_id) references slotpay.staff_members (id, organization_id),
  unique (id, staff_id)
);

create table slotpay.ledger_entries (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references slotpay.organizations (id) on delete cascade,
  branch_id          uuid not null,
  transaction_id     uuid not null unique,
  staff_id           uuid not null,
  gross_amount       bigint not null,
  owner_amount       bigint not null,
  staff_amount       bigint not null,
  -- The rate used, kept so a later change of rates never rewrites what was earned.
  commission_percent smallint not null check (commission_percent between 0 and 100),
  payout_status      slotpay.payout_status not null default 'UNPAID',
  payout_batch_id    uuid,
  created_at         timestamptz not null default now(),
  check (gross_amount > 0 and owner_amount >= 0 and staff_amount >= 0 and owner_amount + staff_amount = gross_amount),
  check ((payout_status = 'PAID_OUT') = (payout_batch_id is not null)),
  foreign key (branch_id, organization_id)      references slotpay.branches (id, organization_id),
  foreign key (transaction_id, organization_id) references slotpay.transactions (id, organization_id),
  foreign key (staff_id, organization_id)       references slotpay.staff_members (id, organization_id),
  -- A batch only pays the staff member it was made for.
  foreign key (payout_batch_id, staff_id)       references slotpay.payout_batches (id, staff_id)
);
create index ledger_entries_unpaid on slotpay.ledger_entries (organization_id, staff_id) where payout_status = 'UNPAID';
create index ledger_entries_branch_time on slotpay.ledger_entries (branch_id, created_at);

create table slotpay_private.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (key, window_start)
);
