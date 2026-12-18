-- SlotPay shares Supabase Auth with another app, so it adds no trigger on auth.users for sign-ups. The profile,
-- business and first branch are made the first time someone opens the dashboard, by this function. It runs on
-- every visit until it finds a membership, and returns the business to show.
create function slotpay_private.ensure_account(p_user uuid, p_email text, p_name text, p_business text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_name     text := left(coalesce(nullif(trim(p_name), ''), split_part(p_email, '@', 1)), 60);
  v_business text := left(coalesce(nullif(trim(p_business), ''), 'Bisnis ' || v_name), 80);
  v_base     text := trim(both '-' from left(regexp_replace(lower(v_business), '[^a-z0-9]+', '-', 'g'), 40));
  v_org      uuid;
  v_branch   uuid;
begin
  if char_length(v_business) < 2 then v_business := 'Bisnis ' || v_business; end if;
  insert into slotpay.profiles (id, email, full_name) values (p_user, lower(p_email), v_name) on conflict (id) do nothing;
  -- Two tabs opening the dashboard at once wait for each other here, so only one business is made.
  perform 1 from slotpay.profiles where id = p_user for update;

  select organization_id into v_org from slotpay.organization_members where user_id = p_user order by created_at limit 1;
  if v_org is not null then return v_org; end if;
  -- The demo account is added to the demo business by the server and never gets one of its own.
  if exists (select 1 from auth.users where id = p_user and raw_app_meta_data ->> 'demo' = 'true') then return null; end if;

  if v_base = '' then v_base := 'bisnis'; end if;
  begin
    insert into slotpay.organizations (name, slug, owner_id) values (v_business, v_base, p_user) returning id into v_org;
  exception when unique_violation or check_violation then
    -- The name is taken, or is the name of an app page: add a short random tail.
    insert into slotpay.organizations (name, slug, owner_id)
    values (v_business, left(v_base, 40) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5), p_user)
    returning id into v_org;
  end;
  insert into slotpay.branches (organization_id, name, slug) values (v_org, 'Cabang Utama', 'utama') returning id into v_branch;
  insert into slotpay.organization_members (organization_id, user_id, role) values (v_org, p_user, 'OWNER');
  return v_org;
end $$;

-- Everyone who presses the demo button shares one account. Without this, a visitor could change its password or
-- email and lock out the next one. (The other app in this project guards its own demo account the same way.)
create function slotpay_private.protect_demo_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(old.raw_app_meta_data ->> 'app', '') = 'slotpay' and coalesce(old.raw_app_meta_data ->> 'demo', '') = 'true' and (
       new.encrypted_password is distinct from old.encrypted_password
    or new.email              is distinct from old.email
    or coalesce(new.email_change, '') <> ''
    or coalesce(new.phone_change, '') <> '') then
    raise exception 'The demo account cannot be changed';
  end if;
  return new;
end $$;
create trigger slotpay_protect_demo_user before update on auth.users
  for each row execute function slotpay_private.protect_demo_user();

revoke execute on function slotpay_private.ensure_account(uuid, text, text, text), slotpay_private.protect_demo_user() from public;
grant execute on function slotpay_private.ensure_account(uuid, text, text, text) to slotpay_app;
grant usage on schema slotpay_private to supabase_auth_admin;
grant execute on function slotpay_private.protect_demo_user() to supabase_auth_admin;
