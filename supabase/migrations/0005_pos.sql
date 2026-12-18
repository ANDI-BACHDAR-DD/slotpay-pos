-- Phase 3: the cashier's terminal. A walk-in can buy retail products with the service, so a payment now records
-- how much of it was for the service. Commission is a share of that part only; products stay with the owner.

create table slotpay.products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references slotpay.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 2 and 80),
  price_idr       bigint not null check (price_idr between 1 and 10000000),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (id, organization_id)
);

alter table slotpay.transactions add column service_amount bigint;
update slotpay.transactions set service_amount = gross_amount;
alter table slotpay.transactions
  alter column service_amount set not null,
  add constraint transactions_service_within_gross check (service_amount between 0 and gross_amount);

-- The lines of a receipt, with name and price copied at the time of sale, so a later price change never rewrites one.
create table slotpay.transaction_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transaction_id  uuid not null,
  kind            text not null check (kind in ('SERVICE', 'PRODUCT')),
  service_id      uuid,
  product_id      uuid,
  name            text not null check (char_length(name) between 1 and 80),
  unit_price      bigint not null check (unit_price between 0 and 100000000),
  quantity        integer not null check (quantity between 1 and 99),
  line_total      bigint generated always as (unit_price * quantity) stored,
  foreign key (transaction_id, organization_id) references slotpay.transactions (id, organization_id) on delete cascade,
  foreign key (service_id, organization_id) references slotpay.services (id, organization_id),
  foreign key (product_id, organization_id) references slotpay.products (id, organization_id),
  check ((kind = 'SERVICE') = (service_id is not null)),
  check ((kind = 'PRODUCT') = (product_id is not null))
);
create index transaction_items_transaction on slotpay.transaction_items (transaction_id);

-- A receipt must add up: its lines total the payment, and its service lines total the service part. Checked at
-- commit (deferred), because the payment and its lines are written one after the other in the same transaction.
create function slotpay_private.check_receipt() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_tx      uuid := case when tg_table_name = 'transactions' then coalesce(new.id, old.id) else coalesce(new.transaction_id, old.transaction_id) end;
  v_gross   bigint;
  v_service bigint;
  v_lines   integer;
  v_total   bigint;
  v_svc     bigint;
begin
  select gross_amount, service_amount into v_gross, v_service from slotpay.transactions where id = v_tx;
  if not found then return null; end if;
  select count(*), coalesce(sum(line_total), 0), coalesce(sum(line_total) filter (where kind = 'SERVICE'), 0)
    into v_lines, v_total, v_svc from slotpay.transaction_items where transaction_id = v_tx;
  if v_lines > 0 and (v_total <> v_gross or v_svc <> v_service) then
    raise exception 'Receipt lines (%, service %) do not match the payment (%, service %)', v_total, v_svc, v_gross, v_service
      using errcode = '23514';
  end if;
  return null;
end $$;

create constraint trigger check_receipt after insert or update or delete on slotpay.transaction_items
  deferrable initially deferred for each row execute function slotpay_private.check_receipt();
create constraint trigger check_receipt after update of gross_amount, service_amount on slotpay.transactions
  deferrable initially deferred for each row execute function slotpay_private.check_receipt();

alter table slotpay.products          enable row level security;
alter table slotpay.transaction_items enable row level security;

grant select on slotpay.products, slotpay.transaction_items to slotpay_member;
grant insert, update, delete on slotpay.products to slotpay_member;
create policy member_read on slotpay.products for select to slotpay_member using (slotpay_private.is_member(organization_id));
create policy owner_write on slotpay.products for all to slotpay_member
  using (slotpay_private.is_owner(organization_id)) with check (slotpay_private.is_owner(organization_id));
-- A receipt line is visible to whoever may see its payment: the policy's subquery runs under the payment's own policy.
create policy via_transaction on slotpay.transaction_items for select to slotpay_member
  using (exists (select 1 from slotpay.transactions t where t.id = transaction_id));

grant select, insert, update, delete on slotpay.products to slotpay_app;
grant select, insert, delete on slotpay.transaction_items to slotpay_app;
create policy server_all on slotpay.products          for all to slotpay_app using (true) with check (true);
create policy server_all on slotpay.transaction_items for all to slotpay_app using (true) with check (true);

revoke execute on function slotpay_private.check_receipt() from public;
