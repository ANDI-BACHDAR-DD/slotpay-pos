-- Access model, the same as the other apps in this project but with roles of its own:
--   slotpay_app     the server's login role: sign-up, the public booking page, webhooks, the demo reset.
--   slotpay_member  no login. The server switches to it (SET LOCAL ROLE) for every query made for a signed-in
--                   person, and row-level security decides which rows that person may see.
--   anon, authenticated  Supabase's browser roles get nothing. The schema is not exposed through the Data API,
--                   and even if it were, these roles have no grants on it.
do $$ begin
  if not exists (select from pg_roles where rolname = 'slotpay_member') then create role slotpay_member nologin; end if;
  if not exists (select from pg_roles where rolname = 'slotpay_app') then create role slotpay_app login noinherit; end if;
end $$;
grant slotpay_member to slotpay_app;

revoke all on schema slotpay, slotpay_private from public;
grant usage on schema slotpay, slotpay_private to slotpay_app, slotpay_member;

create function slotpay_private.uid() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- SECURITY DEFINER, so the policies of organization_members can ask about membership without calling themselves.
create function slotpay_private.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from slotpay.organization_members where organization_id = p_org and user_id = slotpay_private.uid())
$$;

create function slotpay_private.is_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from slotpay.organization_members
                 where organization_id = p_org and user_id = slotpay_private.uid() and role = 'OWNER')
$$;

-- An owner sees every branch. A cashier sees the branch they work at.
create function slotpay_private.can_see_branch(p_org uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from slotpay.organization_members
                 where organization_id = p_org and user_id = slotpay_private.uid()
                   and (role = 'OWNER' or branch_id = p_branch))
$$;

-- Staff records that belong to the signed-in person, so a barber can see their own commission.
create function slotpay_private.is_me(p_staff uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from slotpay.staff_members where id = p_staff and user_id = slotpay_private.uid())
$$;

-- Counts one hit and says whether the caller is still within the limit.
create function slotpay_private.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language sql security definer set search_path = '' as $$
  insert into slotpay_private.rate_limits as r (key, window_start)
  values (p_key, to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds))
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits <= p_limit;
$$;

alter table slotpay.profiles             enable row level security;
alter table slotpay.organizations        enable row level security;
alter table slotpay.organization_members enable row level security;
alter table slotpay.branches             enable row level security;
alter table slotpay.staff_members        enable row level security;
alter table slotpay.services             enable row level security;
alter table slotpay.bookings             enable row level security;
alter table slotpay.transactions         enable row level security;
alter table slotpay.webhook_events       enable row level security;
alter table slotpay.payout_batches       enable row level security;
alter table slotpay.ledger_entries       enable row level security;
alter table slotpay_private.rate_limits  enable row level security;

-- Signed-in people -------------------------------------------------------------------------------------------
grant select on slotpay.profiles, slotpay.organizations, slotpay.organization_members, slotpay.branches,
  slotpay.staff_members, slotpay.services, slotpay.bookings, slotpay.transactions, slotpay.payout_batches,
  slotpay.ledger_entries to slotpay_member;
grant update (full_name) on slotpay.profiles to slotpay_member;
grant update (name) on slotpay.organizations to slotpay_member;
-- The catalog is the owner's to manage. Bookings, payments, the ledger and payouts are written by the server,
-- each in one transaction with the checks it needs, and never row by row from a page.
grant insert, update, delete on slotpay.branches, slotpay.staff_members, slotpay.services to slotpay_member;

create policy own_read on slotpay.profiles for select to slotpay_member using (id = (select slotpay_private.uid()));
create policy own_update on slotpay.profiles for update to slotpay_member
  using (id = (select slotpay_private.uid())) with check (id = (select slotpay_private.uid()));

create policy member_read on slotpay.organizations for select to slotpay_member using (slotpay_private.is_member(id));
create policy owner_rename on slotpay.organizations for update to slotpay_member
  using (not is_demo and slotpay_private.is_owner(id)) with check (not is_demo and slotpay_private.is_owner(id));

create policy member_read on slotpay.organization_members for select to slotpay_member
  using (slotpay_private.is_member(organization_id));

create policy member_read on slotpay.branches for select to slotpay_member using (slotpay_private.is_member(organization_id));
create policy owner_write on slotpay.branches for all to slotpay_member
  using (slotpay_private.is_owner(organization_id)) with check (slotpay_private.is_owner(organization_id));
create policy member_read on slotpay.staff_members for select to slotpay_member using (slotpay_private.is_member(organization_id));
create policy owner_write on slotpay.staff_members for all to slotpay_member
  using (slotpay_private.is_owner(organization_id)) with check (slotpay_private.is_owner(organization_id));
create policy member_read on slotpay.services for select to slotpay_member using (slotpay_private.is_member(organization_id));
create policy owner_write on slotpay.services for all to slotpay_member
  using (slotpay_private.is_owner(organization_id)) with check (slotpay_private.is_owner(organization_id));

create policy branch_read on slotpay.bookings for select to slotpay_member
  using (slotpay_private.can_see_branch(organization_id, branch_id));
create policy branch_read on slotpay.transactions for select to slotpay_member
  using (slotpay_private.can_see_branch(organization_id, branch_id));

-- What the owner takes home is the owner's business. A barber sees only their own share.
create policy owner_or_self_read on slotpay.ledger_entries for select to slotpay_member
  using (slotpay_private.is_owner(organization_id) or slotpay_private.is_me(staff_id));
create policy owner_or_self_read on slotpay.payout_batches for select to slotpay_member
  using (slotpay_private.is_owner(organization_id) or slotpay_private.is_me(staff_id));

-- The server -------------------------------------------------------------------------------------------------
grant select, insert, update, delete on slotpay.profiles, slotpay.organizations, slotpay.organization_members,
  slotpay.branches, slotpay.staff_members, slotpay.services, slotpay.bookings, slotpay.transactions,
  slotpay.payout_batches to slotpay_app;
-- The webhook log is append-only for the server. Its one delete is the demo reset, and the policy below limits it to
-- events whose order belongs to the demo business.
grant select, insert, delete on slotpay.webhook_events to slotpay_app;
-- The ledger: insert, mark as paid out, and delete only where the guard allows it (the demo).
grant select, insert, delete on slotpay.ledger_entries to slotpay_app;
grant update (payout_status, payout_batch_id) on slotpay.ledger_entries to slotpay_app;

create policy server_all on slotpay.profiles             for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.organizations        for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.organization_members for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.branches             for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.staff_members        for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.services             for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.bookings             for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.transactions         for all to slotpay_app using (true) with check (true);
create policy server_read on slotpay.webhook_events   for select to slotpay_app using (true);
create policy server_insert on slotpay.webhook_events for insert to slotpay_app with check (true);
create policy server_demo_delete on slotpay.webhook_events for delete to slotpay_app using (exists (
  select 1 from slotpay.transactions t join slotpay.organizations o on o.id = t.organization_id
  where t.midtrans_order_id = webhook_events.order_id and o.is_demo
));
create policy server_all on slotpay.payout_batches       for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.ledger_entries       for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay_private.rate_limits  for all to slotpay_app using (true) with check (true);
grant select, insert, update, delete on slotpay_private.rate_limits to slotpay_app;

revoke execute on all functions in schema slotpay_private from public;
grant execute on function slotpay_private.uid(), slotpay_private.is_member(uuid), slotpay_private.is_owner(uuid),
  slotpay_private.can_see_branch(uuid, uuid), slotpay_private.is_me(uuid) to slotpay_app, slotpay_member;
grant execute on function slotpay_private.hit_rate_limit(text, integer, integer) to slotpay_app;
