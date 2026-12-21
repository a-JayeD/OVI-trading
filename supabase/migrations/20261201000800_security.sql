-- =============================================================================
-- OVI DRIVE — Migration 0800: Row Level Security and privileges
-- -----------------------------------------------------------------------------
-- Model
--   * RLS is enabled on every table. Policies call app.has_perm() wrapped in
--     a sub-select so it is evaluated once per statement.
--   * Privileges are revoked wholesale and re-granted precisely. UPDATE is
--     granted per column so that status fields, amounts and identifiers can
--     only change through audited workflow functions.
--   * anon (public website) gets no table access at all; the server calls the
--     app.public_* functions on its behalf.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Start from zero
-- -----------------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all tables    in schema app    from public, anon, authenticated;
revoke all on all functions in schema app    from public, anon, authenticated;
revoke all on all tables    in schema audit  from public, anon, authenticated;
revoke all on all functions in schema audit  from public, anon, authenticated;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema app    revoke execute on functions from public, anon, authenticated;
alter default privileges in schema audit  revoke execute on functions from public, anon, authenticated;

grant usage on schema public to anon, authenticated;
grant usage on schema app to anon, authenticated;
grant usage on schema audit to authenticated;

-- Helper functions used inside policies, column defaults and generated columns
grant execute on function
  app.tz(), app.today(), app.me(), app.has_perm(text), app.my_permissions(), app.require_perm(text),
  app.fail(text), app.next_number(text), app.normalize_phone(text),
  app.can_access_customer(uuid), app.can_access_lead(uuid), app.owns_deal(uuid, uuid),
  app.sale_outstanding(uuid)
to authenticated;

-- Workflow functions callable by signed-in employees (each checks permissions)
grant execute on function
  app.change_vehicle_status(uuid, text, text),
  app.create_quotation(uuid, uuid, uuid, numeric, numeric, jsonb, date, text, text),
  app.submit_quotation(uuid), app.mark_quotation_sent(uuid), app.revise_quotation(uuid),
  app.create_reservation(uuid, uuid, uuid, uuid, timestamptz, numeric, boolean, text),
  app.cancel_reservation(uuid, text),
  app.complete_sale(uuid, date, date, text),
  app.record_delivery(uuid, boolean, boolean, int, text, text[], boolean, text, text, text),
  app.request_sale_cancellation(uuid, text),
  app.confirm_payment(uuid), app.void_payment(uuid, text),
  app.request_refund(uuid, uuid, numeric, text),
  app.submit_purchase_order(uuid),
  app.decide_approval(uuid, boolean, text),
  app.void_vehicle_cost(uuid, text),
  app.allocate_shared_cost(uuid[], text, text, text, uuid, text, numeric, numeric, date, boolean),
  app.merge_customers(uuid, uuid)
to authenticated;

-- Public website (anonymous) — narrow, whitelisted functions only
grant execute on function
  app.public_catalogue(text, text, text, int, numeric, text, int, int),
  app.public_image_path(uuid),
  app.public_submit_enquiry(text, text, text, text, text, text, date),
  app.normalize_phone(text), app.fail(text)
to anon;

-- -----------------------------------------------------------------------------
-- Enable RLS everywhere
-- -----------------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'audit') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

-- Convenience: "is an active employee"
create or replace function app.is_employee() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.me() is not null
$$;
grant execute on function app.is_employee() to authenticated;

-- =============================================================================
-- Foundation
-- =============================================================================
grant select on public.company_settings, public.business_policies, public.branches,
                public.permissions, public.roles, public.role_permissions,
                public.employees, public.employee_roles to authenticated;

create policy company_settings_read on public.company_settings for select to authenticated
  using ((select app.is_employee()));
create policy company_settings_write on public.company_settings for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant update (company_name, legal_name, parent_company, product_name, product_tagline, company_slogan,
              address, phone, whatsapp_number, email, website, logo_path, opening_hours, timezone,
              default_locale, quotation_terms, details_verified, details_verified_at)
  on public.company_settings to authenticated;

create policy business_policies_read on public.business_policies for select to authenticated
  using ((select app.is_employee()));
create policy business_policies_write on public.business_policies for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant update (reservation_default_days, reservation_requires_approval, reservation_min_deposit_pct,
              quotation_validity_days, discount_auto_approve_pct, discount_manager_limit_pct,
              expense_approval_threshold, inventory_ageing_alert_days, inventory_attention_days,
              payment_due_days_default, allow_delivery_with_balance, website_show_reserved,
              website_show_sold, reviewed_at, reviewed_by)
  on public.business_policies to authenticated;

create policy branches_read on public.branches for select to authenticated using ((select app.is_employee()));
create policy branches_insert on public.branches for insert to authenticated
  with check ((select app.has_perm('settings.manage')));
create policy branches_update on public.branches for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (name, address, phone, is_active), update (name, address, phone, is_active) on public.branches to authenticated;

create policy permissions_read on public.permissions for select to authenticated using ((select app.is_employee()));

create policy roles_read on public.roles for select to authenticated using ((select app.is_employee()));
create policy roles_insert on public.roles for insert to authenticated with check ((select app.has_perm('team.roles')));
create policy roles_update on public.roles for update to authenticated
  using ((select app.has_perm('team.roles'))) with check ((select app.has_perm('team.roles')));
create policy roles_delete on public.roles for delete to authenticated using ((select app.has_perm('team.roles')));
grant insert (code, name, description, is_active), update (name, description, is_active), delete on public.roles to authenticated;

create policy role_permissions_read on public.role_permissions for select to authenticated using ((select app.is_employee()));
create policy role_permissions_insert on public.role_permissions for insert to authenticated
  with check ((select app.has_perm('team.roles')));
create policy role_permissions_delete on public.role_permissions for delete to authenticated
  using ((select app.has_perm('team.roles')));
grant insert (role_id, permission_code), delete on public.role_permissions to authenticated;

-- Employees: every active employee can see the staff directory (names are
-- needed for assignment). A signed-in user can always read their own row.
create policy employees_read on public.employees for select to authenticated
  using ((select app.is_employee()) or user_id = (select auth.uid()));
create policy employees_insert on public.employees for insert to authenticated
  with check ((select app.has_perm('team.manage')));
create policy employees_update on public.employees for update to authenticated
  using ((select app.has_perm('team.manage'))) with check ((select app.has_perm('team.manage')));
grant insert (employee_code, full_name, email, phone, position, department, branch_id, reporting_manager_id,
              account_status, employment_status),
      update (employee_code, full_name, email, phone, position, department, branch_id, reporting_manager_id,
              account_status, employment_status)
  on public.employees to authenticated;

create policy employee_roles_read on public.employee_roles for select to authenticated using ((select app.is_employee()));
create policy employee_roles_insert on public.employee_roles for insert to authenticated
  with check ((select app.has_perm('team.manage')));
create policy employee_roles_delete on public.employee_roles for delete to authenticated
  using ((select app.has_perm('team.manage')));
grant insert (employee_id, role_id), delete on public.employee_roles to authenticated;

-- Audit log: read-only, and only for holders of audit.view
grant select on audit.audit_logs to authenticated;
create policy audit_logs_read on audit.audit_logs for select to authenticated
  using ((select app.has_perm('audit.view')));

-- =============================================================================
-- Reference data (lookups, statuses, stages, brands, models)
-- =============================================================================
grant select on public.lookups, public.vehicle_statuses, public.vehicle_status_transitions,
                public.lead_stages, public.vehicle_brands, public.vehicle_models to authenticated;

create policy lookups_read on public.lookups for select to authenticated using ((select app.is_employee()));
create policy lookups_insert on public.lookups for insert to authenticated with check ((select app.has_perm('settings.manage')));
create policy lookups_update on public.lookups for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (category, code, label, sort_order, is_active, metadata),
      update (label, sort_order, is_active, metadata) on public.lookups to authenticated;

create policy vehicle_statuses_read on public.vehicle_statuses for select to authenticated using ((select app.is_employee()));
create policy vehicle_statuses_insert on public.vehicle_statuses for insert to authenticated
  with check ((select app.has_perm('settings.manage')) and not is_system and not workflow_only);
create policy vehicle_statuses_update on public.vehicle_statuses for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (code, label, stage, sort_order, is_sellable, tone), update (label, sort_order, is_active, tone)
  on public.vehicle_statuses to authenticated;

create policy vehicle_status_transitions_read on public.vehicle_status_transitions for select to authenticated
  using ((select app.is_employee()));
create policy vehicle_status_transitions_insert on public.vehicle_status_transitions for insert to authenticated
  with check ((select app.has_perm('settings.manage')));
create policy vehicle_status_transitions_delete on public.vehicle_status_transitions for delete to authenticated
  using ((select app.has_perm('settings.manage')));
grant insert (from_status, to_status), delete on public.vehicle_status_transitions to authenticated;

create policy lead_stages_read on public.lead_stages for select to authenticated using ((select app.is_employee()));
create policy lead_stages_insert on public.lead_stages for insert to authenticated
  with check ((select app.has_perm('settings.manage')) and not is_system and outcome = 'open');
create policy lead_stages_update on public.lead_stages for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (code, label, sort_order, probability), update (label, sort_order, probability, is_active)
  on public.lead_stages to authenticated;

create policy vehicle_brands_read on public.vehicle_brands for select to authenticated using ((select app.is_employee()));
create policy vehicle_brands_insert on public.vehicle_brands for insert to authenticated
  with check ((select app.has_perm('inventory.create')) or (select app.has_perm('settings.manage')));
create policy vehicle_brands_update on public.vehicle_brands for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (name, country), update (name, country, is_active) on public.vehicle_brands to authenticated;

create policy vehicle_models_read on public.vehicle_models for select to authenticated using ((select app.is_employee()));
create policy vehicle_models_insert on public.vehicle_models for insert to authenticated
  with check ((select app.has_perm('inventory.create')) or (select app.has_perm('settings.manage')));
create policy vehicle_models_update on public.vehicle_models for update to authenticated
  using ((select app.has_perm('settings.manage'))) with check ((select app.has_perm('settings.manage')));
grant insert (brand_id, name), update (name, is_active) on public.vehicle_models to authenticated;

-- =============================================================================
-- Inventory
-- =============================================================================
grant select on public.vehicles, public.vehicle_status_history, public.vehicle_images to authenticated;

create policy vehicles_read on public.vehicles for select to authenticated
  using ((select app.has_perm('inventory.view')));
create policy vehicles_insert on public.vehicles for insert to authenticated
  with check ((select app.has_perm('inventory.create')));
-- Holders of inventory.pricing / inventory.publish (e.g. a sales manager) may
-- update the commercial fields only; app.guard_vehicle_commercial() rejects
-- any other change unless the user also holds inventory.edit.
create policy vehicles_update on public.vehicles for update to authenticated
  using ((select app.has_perm('inventory.edit')) or (select app.has_perm('inventory.pricing'))
         or (select app.has_perm('inventory.publish')))
  with check ((select app.has_perm('inventory.edit')) or (select app.has_perm('inventory.pricing'))
              or (select app.has_perm('inventory.publish')));
grant insert (brand_id, model_id, variant, model_year, manufacture_year, chassis_no, vin, engine_no,
              registration_no, origin_country, import_source, exterior_color, interior_color, engine_cc,
              engine_config, fuel_type, transmission, drivetrain, body_type, mileage_km, seats,
              specifications, features, condition, auction_grade, mechanical_condition, exterior_condition,
              interior_condition, inspection_notes, status, branch_id, test_drive_allowed, listed_price,
              price_on_request, is_public, public_title, public_description, internal_notes),
      update (brand_id, model_id, variant, model_year, manufacture_year, chassis_no, vin, engine_no,
              registration_no, origin_country, import_source, exterior_color, interior_color, engine_cc,
              engine_config, fuel_type, transmission, drivetrain, body_type, mileage_km, seats,
              specifications, features, condition, auction_grade, mechanical_condition, exterior_condition,
              interior_condition, inspection_notes, branch_id, test_drive_allowed, listed_price,
              price_on_request, is_public, public_title, public_description, internal_notes)
  on public.vehicles to authenticated;

create policy vehicle_status_history_read on public.vehicle_status_history for select to authenticated
  using ((select app.has_perm('inventory.view')));

create policy vehicle_acquisitions_read on public.vehicle_acquisitions for select to authenticated
  using ((select app.has_perm('procurement.view')));
create policy vehicle_acquisitions_insert on public.vehicle_acquisitions for insert to authenticated
  with check ((select app.has_perm('procurement.manage')));
create policy vehicle_acquisitions_update on public.vehicle_acquisitions for update to authenticated
  using ((select app.has_perm('procurement.manage'))) with check ((select app.has_perm('procurement.manage')));
grant select on public.vehicle_acquisitions to authenticated;
grant insert (vehicle_id, supplier_id, purchase_date, purchase_reference, auction_house, auction_lot_no, notes),
      update (supplier_id, purchase_date, purchase_reference, auction_house, auction_lot_no, notes)
  on public.vehicle_acquisitions to authenticated;

create policy vehicle_images_read on public.vehicle_images for select to authenticated
  using ((select app.has_perm('inventory.view')));
create policy vehicle_images_insert on public.vehicle_images for insert to authenticated
  with check ((select app.has_perm('inventory.images')));
create policy vehicle_images_update on public.vehicle_images for update to authenticated
  using ((select app.has_perm('inventory.images'))) with check ((select app.has_perm('inventory.images')));
grant insert (vehicle_id, storage_path, file_name, mime_type, size_bytes, caption, sort_order, is_primary, is_public),
      update (caption, sort_order, is_primary, is_public, removed_at, removed_by)
  on public.vehicle_images to authenticated;

-- Documents: confidential files need an additional permission.
create policy documents_read on public.documents for select to authenticated
  using (
    ((select app.has_perm('documents.view')) or uploaded_by = (select app.me()))
    and (not is_confidential or (select app.has_perm('documents.confidential')))
    and (removed_at is null or (select app.has_perm('documents.manage')))
  );
create policy documents_insert on public.documents for insert to authenticated
  with check ((select app.has_perm('documents.upload'))
              and (not is_confidential or (select app.has_perm('documents.confidential'))));
create policy documents_update on public.documents for update to authenticated
  using ((select app.has_perm('documents.manage'))) with check ((select app.has_perm('documents.manage')));
grant select on public.documents to authenticated;
grant insert (category, title, storage_path, file_name, mime_type, size_bytes, sha256, vehicle_id, partner_id,
              customer_id, sale_id, reservation_id, quotation_id, payment_id, expense_id, shipment_id,
              purchase_order_id, is_confidential, expires_on, version, previous_version_id, notes),
      update (title, category, is_confidential, expires_on, notes, removed_at, removed_by, removal_reason)
  on public.documents to authenticated;

create policy document_access_log_read on public.document_access_log for select to authenticated
  using ((select app.has_perm('documents.manage')) or (select app.has_perm('audit.view')));
grant select on public.document_access_log to authenticated;

-- Partners
create policy partners_read on public.partners for select to authenticated
  using ((select app.has_perm('partners.view')));
create policy partners_insert on public.partners for insert to authenticated
  with check ((select app.has_perm('partners.manage')));
create policy partners_update on public.partners for update to authenticated
  using ((select app.has_perm('partners.manage'))) with check ((select app.has_perm('partners.manage')));
grant select on public.partners to authenticated;
grant insert (name, company_name, partner_types, country, contact_person, email, phone, address, website,
              agreement_summary, relationship_status, notes, is_active),
      update (name, company_name, partner_types, country, contact_person, email, phone, address, website,
              agreement_summary, relationship_status, verified_at, verified_by, notes, is_active)
  on public.partners to authenticated;

-- =============================================================================
-- CRM
-- =============================================================================
grant select on public.customers, public.leads, public.lead_activities, public.lead_assignments,
                public.appointments to authenticated;

create policy customers_read on public.customers for select to authenticated
  using (
    (select app.has_perm('crm.view_all'))
    or assigned_employee_id = (select app.me())
    or created_by = (select app.me())
    or exists (select 1 from public.leads l
               where l.customer_id = customers.id and l.assigned_employee_id = (select app.me()))
  );
create policy customers_insert on public.customers for insert to authenticated
  with check (
    (select app.has_perm('crm.manage'))
    and (assigned_employee_id is null or assigned_employee_id = (select app.me()) or (select app.has_perm('crm.assign')))
  );
create policy customers_update on public.customers for update to authenticated
  using (
    (select app.has_perm('crm.manage'))
    and ((select app.has_perm('crm.view_all')) or assigned_employee_id = (select app.me()) or created_by = (select app.me()))
  )
  with check (
    assigned_employee_id is null or assigned_employee_id = (select app.me()) or (select app.has_perm('crm.assign'))
  );
grant insert (customer_type, full_name, company_name, designation, phone, alt_phone, email, address, city,
              preferred_channel, source, interests, assigned_employee_id, notes),
      update (customer_type, full_name, company_name, designation, phone, alt_phone, email, address, city,
              preferred_channel, source, interests, assigned_employee_id, notes, is_active)
  on public.customers to authenticated;

create policy leads_read on public.leads for select to authenticated
  using (
    (select app.has_perm('crm.view_all'))
    or assigned_employee_id = (select app.me())
    or created_by = (select app.me())
  );
create policy leads_insert on public.leads for insert to authenticated
  with check (
    (select app.has_perm('crm.manage'))
    and app.can_access_customer(customer_id)
    and (assigned_employee_id is null or assigned_employee_id = (select app.me()) or (select app.has_perm('crm.assign')))
  );
create policy leads_update on public.leads for update to authenticated
  using (
    (select app.has_perm('crm.manage'))
    and ((select app.has_perm('crm.view_all')) or assigned_employee_id = (select app.me()) or created_by = (select app.me()))
  )
  with check (
    assigned_employee_id is null or assigned_employee_id = (select app.me()) or (select app.has_perm('crm.assign'))
  );
grant insert (customer_id, vehicle_id, interest_brand_id, interest_model_id, preferred_specs, budget_min,
              budget_max, purchase_timeline, source, source_detail, stage, priority, assigned_employee_id, notes),
      update (vehicle_id, interest_brand_id, interest_model_id, preferred_specs, budget_min, budget_max,
              purchase_timeline, source, source_detail, stage, priority, assigned_employee_id,
              lost_reason, lost_notes, notes)
  on public.leads to authenticated;

create policy lead_activities_read on public.lead_activities for select to authenticated
  using (
    (select app.has_perm('crm.view_all'))
    or employee_id = (select app.me())
    or created_by = (select app.me())
    or (lead_id is not null and app.can_access_lead(lead_id))
  );
create policy lead_activities_insert on public.lead_activities for insert to authenticated
  with check (
    (select app.has_perm('crm.manage'))
    and app.can_access_customer(customer_id)
    and (lead_id is null or app.can_access_lead(lead_id))
    and activity_type not in ('stage_change', 'assignment')
  );
create policy lead_activities_update on public.lead_activities for update to authenticated
  using (
    (select app.has_perm('crm.manage'))
    and ((select app.has_perm('crm.view_all')) or employee_id = (select app.me()) or created_by = (select app.me()))
  )
  with check (true);
grant insert (lead_id, customer_id, activity_type, direction, summary, outcome, occurred_at, due_at,
              completed_at, employee_id),
      update (outcome, completed_at, due_at)
  on public.lead_activities to authenticated;

create policy lead_assignments_read on public.lead_assignments for select to authenticated
  using (app.can_access_lead(lead_id));

create policy appointments_read on public.appointments for select to authenticated
  using (
    (select app.has_perm('appointments.view_all'))
    or employee_id = (select app.me())
    or created_by = (select app.me())
  );
create policy appointments_insert on public.appointments for insert to authenticated
  with check (
    (select app.has_perm('appointments.manage'))
    and app.can_access_customer(customer_id)
    and (employee_id = (select app.me()) or (select app.has_perm('appointments.view_all')))
  );
create policy appointments_update on public.appointments for update to authenticated
  using (
    (select app.has_perm('appointments.manage'))
    and ((select app.has_perm('appointments.view_all')) or employee_id = (select app.me()) or created_by = (select app.me()))
  )
  with check (employee_id = (select app.me()) or (select app.has_perm('appointments.view_all')));
grant insert (appointment_type, customer_id, lead_id, vehicle_id, employee_id, branch_id, starts_at, ends_at,
              status, notes),
      update (appointment_type, vehicle_id, employee_id, branch_id, starts_at, ends_at, status, notes,
              outcome_notes, cancellation_reason)
  on public.appointments to authenticated;

-- =============================================================================
-- Procurement
-- =============================================================================
grant select on public.purchase_orders, public.purchase_order_items, public.shipments,
                public.shipment_vehicles, public.supplier_bills, public.vehicle_costs to authenticated;

create policy purchase_orders_read on public.purchase_orders for select to authenticated
  using ((select app.has_perm('procurement.view')));
create policy purchase_orders_insert on public.purchase_orders for insert to authenticated
  with check ((select app.has_perm('procurement.manage')));
create policy purchase_orders_update on public.purchase_orders for update to authenticated
  using ((select app.has_perm('procurement.manage'))) with check ((select app.has_perm('procurement.manage')));
grant insert (supplier_id, currency, exchange_rate, payment_terms, expected_delivery_date,
              responsible_employee_id, notes),
      update (payment_terms, expected_delivery_date, responsible_employee_id, notes, status,
              cancelled_reason, currency, exchange_rate, supplier_id)
  on public.purchase_orders to authenticated;

create policy purchase_order_items_read on public.purchase_order_items for select to authenticated
  using ((select app.has_perm('procurement.view')));
create policy purchase_order_items_insert on public.purchase_order_items for insert to authenticated
  with check ((select app.has_perm('procurement.manage')));
create policy purchase_order_items_update on public.purchase_order_items for update to authenticated
  using ((select app.has_perm('procurement.manage'))) with check ((select app.has_perm('procurement.manage')));
create policy purchase_order_items_delete on public.purchase_order_items for delete to authenticated
  using ((select app.has_perm('procurement.manage')));
grant insert (purchase_order_id, vehicle_id, description, unit_price),
      update (description, unit_price), delete
  on public.purchase_order_items to authenticated;

create policy shipments_read on public.shipments for select to authenticated
  using ((select app.has_perm('procurement.view')) or (select app.has_perm('inventory.view')));
create policy shipments_insert on public.shipments for insert to authenticated
  with check ((select app.has_perm('procurement.manage')));
create policy shipments_update on public.shipments for update to authenticated
  using ((select app.has_perm('procurement.manage'))) with check ((select app.has_perm('procurement.manage')));
grant insert (reference, shipping_line, vessel_name, voyage_no, container_no, forwarder_partner_id,
              clearing_agent_id, departure_port, destination_port, departure_date, expected_arrival_date,
              actual_arrival_date, status, documents_status, clearance_status, notes),
      update (reference, shipping_line, vessel_name, voyage_no, container_no, forwarder_partner_id,
              clearing_agent_id, departure_port, destination_port, departure_date, expected_arrival_date,
              actual_arrival_date, status, documents_status, clearance_status, notes)
  on public.shipments to authenticated;

create policy shipment_vehicles_read on public.shipment_vehicles for select to authenticated
  using ((select app.has_perm('procurement.view')) or (select app.has_perm('inventory.view')));
create policy shipment_vehicles_insert on public.shipment_vehicles for insert to authenticated
  with check ((select app.has_perm('procurement.manage')));
create policy shipment_vehicles_delete on public.shipment_vehicles for delete to authenticated
  using ((select app.has_perm('procurement.manage')));
grant insert (shipment_id, vehicle_id), delete on public.shipment_vehicles to authenticated;

create policy supplier_bills_read on public.supplier_bills for select to authenticated
  using ((select app.has_perm('finance.view')) or (select app.has_perm('procurement.view')));
create policy supplier_bills_insert on public.supplier_bills for insert to authenticated
  with check ((select app.has_perm('finance.bills')));
create policy supplier_bills_update on public.supplier_bills for update to authenticated
  using ((select app.has_perm('finance.bills'))) with check ((select app.has_perm('finance.bills')));
grant insert (supplier_invoice_no, supplier_id, purchase_order_id, vehicle_id, description, bill_date, due_date,
              currency, exchange_rate, amount),
      update (supplier_invoice_no, description, due_date, status, void_reason)
  on public.supplier_bills to authenticated;

-- Vehicle costs: append-only; reading requires costs.view.
create policy vehicle_costs_read on public.vehicle_costs for select to authenticated
  using ((select app.has_perm('costs.view')));
create policy vehicle_costs_insert on public.vehicle_costs for insert to authenticated
  with check ((select app.has_perm('costs.manage')) and source_type in ('manual', 'correction'));
grant insert (vehicle_id, category, description, partner_id, currency, exchange_rate, amount, is_estimate,
              incurred_on, source_type, replaces_cost_id)
  on public.vehicle_costs to authenticated;

-- =============================================================================
-- Sales & finance
-- =============================================================================
grant select on public.approval_requests, public.quotations, public.reservations, public.sales,
                public.deliveries, public.financial_accounts, public.expenses, public.refunds,
                public.payments, public.notifications to authenticated;

create policy approval_requests_read on public.approval_requests for select to authenticated
  using (
    requested_by = (select app.me())
    or app.has_perm(required_permission)
    or (request_type = 'discount' and (select app.has_perm('sales.discount.approve_any')))
    or (select app.has_perm('audit.view'))
  );

create policy quotations_read on public.quotations for select to authenticated
  using ((select app.has_perm('sales.view_all')) or app.owns_deal(employee_id, created_by)
         or (select app.has_perm('finance.view')));
create policy quotations_update on public.quotations for update to authenticated
  using ((select app.has_perm('sales.quotations.manage'))
         and ((select app.has_perm('sales.view_all')) or app.owns_deal(employee_id, created_by)))
  with check (true);
grant update (quoted_price, discount_amount, fees, valid_until, terms, notes) on public.quotations to authenticated;

create policy reservations_read on public.reservations for select to authenticated
  using ((select app.has_perm('sales.view_all')) or app.owns_deal(employee_id, created_by)
         or (select app.has_perm('finance.view')));

create policy sales_read on public.sales for select to authenticated
  using ((select app.has_perm('sales.view_all')) or app.owns_deal(employee_id, created_by)
         or (select app.has_perm('finance.view')));
create policy sales_update on public.sales for update to authenticated
  using ((select app.has_perm('sales.complete'))
         and ((select app.has_perm('sales.view_all')) or app.owns_deal(employee_id, created_by)))
  with check (true);
grant update (notes, payment_due_date) on public.sales to authenticated;

create policy deliveries_read on public.deliveries for select to authenticated
  using (exists (select 1 from public.sales s where s.id = deliveries.sale_id));

create policy financial_accounts_read on public.financial_accounts for select to authenticated
  using ((select app.has_perm('finance.view')) or (select app.has_perm('finance.payments.record')));
create policy financial_accounts_insert on public.financial_accounts for insert to authenticated
  with check ((select app.has_perm('finance.accounts')));
create policy financial_accounts_update on public.financial_accounts for update to authenticated
  using ((select app.has_perm('finance.accounts'))) with check ((select app.has_perm('finance.accounts')));
grant insert (name, account_type, institution, account_ref, currency, opening_balance, opened_on, is_active),
      update (name, institution, account_ref, is_active)
  on public.financial_accounts to authenticated;

create policy expenses_read on public.expenses for select to authenticated
  using ((select app.has_perm('finance.view')) or employee_id = (select app.me()) or created_by = (select app.me()));
create policy expenses_insert on public.expenses for insert to authenticated
  with check ((select app.has_perm('finance.expenses.submit')));
grant insert (category, description, currency, exchange_rate, amount, expense_date, vehicle_id, cost_category,
              partner_id, employee_id)
  on public.expenses to authenticated;

create policy refunds_read on public.refunds for select to authenticated
  using ((select app.has_perm('finance.view')) or requested_by = (select app.me()));

create policy payments_read on public.payments for select to authenticated
  using (
    (select app.has_perm('finance.view'))
    or recorded_by = (select app.me())
    or exists (select 1 from public.sales s where s.id = payments.sale_id and s.employee_id = (select app.me()))
    or exists (select 1 from public.reservations r where r.id = payments.reservation_id and r.employee_id = (select app.me()))
  );
create policy payments_insert on public.payments for insert to authenticated
  with check ((select app.has_perm('finance.payments.record')));
grant insert (direction, payment_type, amount, currency, exchange_rate, method, reference_no, account_id, paid_on,
              customer_id, reservation_id, sale_id, supplier_bill_id, expense_id, refund_id, notes)
  on public.payments to authenticated;

create policy notifications_read on public.notifications for select to authenticated
  using (employee_id = (select app.me()));
create policy notifications_update on public.notifications for update to authenticated
  using (employee_id = (select app.me())) with check (employee_id = (select app.me()));
grant update (read_at) on public.notifications to authenticated;

create policy notification_deliveries_read on public.notification_deliveries for select to authenticated
  using ((select app.has_perm('audit.view')));
grant select on public.notification_deliveries to authenticated;

-- =============================================================================
-- Reporting views (security_invoker — underlying RLS applies)
-- =============================================================================
grant select on public.v_vehicle_received, public.v_inventory, public.v_vehicle_landed_cost,
                public.v_vehicle_profitability, public.v_customer_receivables, public.v_supplier_payables,
                public.v_account_balances to authenticated;
