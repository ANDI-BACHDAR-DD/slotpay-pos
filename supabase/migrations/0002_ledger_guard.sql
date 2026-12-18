-- The ledger is append-only. Once written, an entry can change in one way only: UNPAID to PAID_OUT, joined to a
-- payout batch. The amounts, the staff member and the transaction never change. A mistake is corrected with a new
-- entry, the way an accountant would, so the history always adds up.
create function slotpay_private.guard_ledger() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- The shared demo is rebuilt from scratch now and then. Real books are never deleted.
    if exists (select 1 from slotpay.organizations where id = old.organization_id and is_demo) then
      return old;
    end if;
    raise exception 'Ledger entries cannot be deleted' using errcode = 'P0001';
  end if;

  if (new.id, new.organization_id, new.branch_id, new.transaction_id, new.staff_id, new.gross_amount, new.owner_amount,
      new.staff_amount, new.commission_percent, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.branch_id, old.transaction_id, old.staff_id, old.gross_amount, old.owner_amount,
      old.staff_amount, old.commission_percent, old.created_at) then
    raise exception 'Ledger entries cannot be changed' using errcode = 'P0001';
  end if;
  if not (old.payout_status = 'UNPAID' and new.payout_status = 'PAID_OUT') then
    raise exception 'A ledger entry can only move from UNPAID to PAID_OUT' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger guard_ledger before update or delete on slotpay.ledger_entries
  for each row execute function slotpay_private.guard_ledger();
