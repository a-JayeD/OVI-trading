-- =============================================================================
-- OVI DRIVE — Migration 1100: Customer visibility for finance and deal oversight
-- -----------------------------------------------------------------------------
-- Finance staff and anyone who can see all deals need the customer's identity
-- on sales, reservations, payments and receipts. They can now read customer
-- records; editing still requires crm.manage (and ownership or crm.view_all).
-- =============================================================================

drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated
  using (
    (select app.has_perm('crm.view_all'))
    or (select app.has_perm('sales.view_all'))
    or (select app.has_perm('finance.view'))
    or assigned_employee_id = (select app.me())
    or created_by = (select app.me())
    or exists (select 1 from public.leads l
               where l.customer_id = customers.id and l.assigned_employee_id = (select app.me()))
  );
