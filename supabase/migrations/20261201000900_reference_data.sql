-- =============================================================================
-- OVI DRIVE — Migration 0900: Reference data and initial configuration
-- -----------------------------------------------------------------------------
-- Everything here is a configurable starting point. Company details come from
-- public listings and are stored as UNVERIFIED until management confirms them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Company profile (unverified public information) and default policies
-- -----------------------------------------------------------------------------
insert into public.company_settings (company_name, parent_company, product_name, product_tagline, company_slogan,
  address, phone, whatsapp_number, email, opening_hours, base_currency, timezone, default_locale,
  quotation_terms, details_verified)
values ('OVI Trading', 'HANIF ENTERPRISE', 'OVI DRIVE', 'One Platform. Complete Business Control.', 'All Under One Roof',
  'Plot 1, Road 49, Gulshan 2, Dhaka, Bangladesh', '+8801799993280', '+8801799993280', 'ovitrading@hotmail.com',
  'Saturday–Thursday 10:00–20:00; Friday afternoon–20:00', 'BDT', 'Asia/Dhaka', 'en',
  E'1. Prices are quoted in Bangladeshi Taka (BDT) and are valid until the date shown.\n'
  '2. Vehicle availability is subject to prior sale or reservation.\n'
  '3. A reservation is confirmed only after the booking amount is received and acknowledged.\n'
  '4. [Placeholder — final terms must be confirmed by management before use.]',
  false);

insert into public.business_policies (id) values (true);

insert into public.branches (name, address, phone)
values ('Gulshan Showroom', 'Plot 1, Road 49, Gulshan 2, Dhaka', '+8801799993280');

-- -----------------------------------------------------------------------------
-- Permission catalogue
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, label, description, is_sensitive, sort_order) values
  ('dashboard.executive',        'Dashboard',   'Executive dashboard', 'Company-wide financial and performance figures', true, 10),
  ('settings.manage',            'Settings',    'Manage settings', 'Company profile, policies, lookups and workflow configuration', true, 20),
  ('team.manage',                'Team',        'Manage employees', 'Invite, edit, suspend employees and assign roles', true, 30),
  ('team.roles',                 'Team',        'Manage roles', 'Create roles and change role permissions', true, 31),
  ('audit.view',                 'Audit',       'View audit history', 'Read the tamper-evident audit log', true, 40),
  ('inventory.view',             'Inventory',   'View inventory', 'View vehicle records, specifications and status history', false, 100),
  ('inventory.create',           'Inventory',   'Add vehicles', 'Create vehicle records', false, 101),
  ('inventory.edit',             'Inventory',   'Edit vehicles', 'Edit vehicle details and condition', false, 102),
  ('inventory.change_status',    'Inventory',   'Change vehicle status', 'Move vehicles through the lifecycle', false, 103),
  ('inventory.archive',          'Inventory',   'Archive vehicles', 'Archive vehicle records', false, 104),
  ('inventory.pricing',          'Inventory',   'Set selling prices', 'Set and change listed selling prices', true, 105),
  ('inventory.publish',          'Inventory',   'Publish to website', 'Control which vehicles appear on the public website', false, 106),
  ('inventory.images',           'Inventory',   'Manage images', 'Upload and arrange vehicle photographs', false, 107),
  ('procurement.view',           'Procurement', 'View procurement', 'Purchase orders, suppliers on vehicles, shipments', true, 200),
  ('procurement.manage',         'Procurement', 'Manage procurement', 'Create purchase orders and track shipments', true, 201),
  ('procurement.approve',        'Procurement', 'Approve purchase orders', 'Approve or reject purchase orders', true, 202),
  ('partners.view',              'Partners',    'View partners', 'Supplier and partner directory', false, 210),
  ('partners.manage',            'Partners',    'Manage partners', 'Create and edit suppliers and partners', false, 211),
  ('costs.view',                 'Costs',       'View vehicle costs', 'Purchase prices, landed costs and cost lines', true, 220),
  ('costs.manage',               'Costs',       'Record vehicle costs', 'Record cost lines and allocate shared costs', true, 221),
  ('costs.void',                 'Costs',       'Void cost lines', 'Void incorrect cost lines (with reason)', true, 222),
  ('crm.manage',                 'CRM',         'Manage own customers & leads', 'Create and work customers and leads assigned to them', false, 300),
  ('crm.view_all',               'CRM',         'View all customers & leads', 'See every customer and lead, not only assigned ones', false, 301),
  ('crm.assign',                 'CRM',         'Assign leads', 'Assign and reassign leads and customers', false, 302),
  ('crm.merge',                  'CRM',         'Merge customers', 'Merge duplicate customer records', false, 303),
  ('appointments.manage',        'Appointments','Manage appointments', 'Schedule and update own appointments', false, 310),
  ('appointments.view_all',      'Appointments','View all appointments', 'See and schedule appointments for any employee', false, 311),
  ('sales.view_all',             'Sales',       'View all deals', 'See all quotations, reservations and sales', false, 400),
  ('sales.quotations.manage',    'Sales',       'Manage quotations', 'Create, submit, revise and send quotations', false, 401),
  ('sales.discount.approve',     'Sales',       'Approve discounts (limited)', 'Approve discounts up to the manager limit', true, 402),
  ('sales.discount.approve_any', 'Sales',       'Approve any discount', 'Approve discounts above the manager limit', true, 403),
  ('sales.reservations.manage',  'Sales',       'Manage reservations', 'Create and cancel own reservations', false, 404),
  ('sales.reservations.approve', 'Sales',       'Approve reservations', 'Approve reservation requests', false, 405),
  ('sales.reservations.cancel_any','Sales',     'Cancel any reservation', 'Cancel reservations created by others', false, 406),
  ('sales.complete',             'Sales',       'Complete sales', 'Convert approved quotations into sales', false, 407),
  ('sales.deliver',              'Sales',       'Record deliveries', 'Complete the delivery checklist', false, 408),
  ('sales.deliver_with_balance', 'Sales',       'Deliver with balance', 'Deliver despite an outstanding balance (if policy allows)', true, 409),
  ('sales.cancel',               'Sales',       'Approve sale cancellations', 'Approve cancellation of a recorded sale', true, 410),
  ('finance.view',               'Finance',     'View finance', 'Payments, receivables, payables, expenses, accounts', true, 500),
  ('finance.payments.record',    'Finance',     'Record payments', 'Record received and outgoing payments', true, 501),
  ('finance.payments.confirm',   'Finance',     'Confirm payments', 'Verify payments as received / paid', true, 502),
  ('finance.payments.void',      'Finance',     'Approve payment voids', 'Approve voiding of confirmed payments', true, 503),
  ('finance.expenses.submit',    'Finance',     'Submit expenses', 'Record expenses for approval', false, 504),
  ('finance.expenses.approve',   'Finance',     'Approve expenses', 'Approve or reject expenses', true, 505),
  ('finance.refunds.request',    'Finance',     'Request refunds', 'Raise refund requests', true, 506),
  ('finance.refunds.approve',    'Finance',     'Approve refunds', 'Approve or reject refunds', true, 507),
  ('finance.accounts',           'Finance',     'Manage accounts', 'Create and edit cash, bank and MFS accounts', true, 508),
  ('finance.bills',              'Finance',     'Manage supplier bills', 'Record and void supplier bills', true, 509),
  ('documents.view',             'Documents',   'View documents', 'Open non-confidential documents', false, 600),
  ('documents.upload',           'Documents',   'Upload documents', 'Upload documents to records', false, 601),
  ('documents.confidential',     'Documents',   'Confidential documents', 'Access documents marked confidential', true, 602),
  ('documents.manage',           'Documents',   'Manage documents', 'Edit, remove and audit document access', true, 603),
  ('reports.inventory',          'Reports',     'Inventory reports', 'Stock, ageing, import progress', false, 700),
  ('reports.sales',              'Reports',     'Sales reports', 'Sales, conversion and pipeline reports', false, 701),
  ('reports.finance',            'Reports',     'Finance reports', 'Receivables, payables, expenses, cash', true, 702),
  ('reports.profitability',      'Reports',     'Profitability reports', 'Vehicle-level margins and landed cost', true, 703),
  ('reports.team',               'Reports',     'Team performance', 'Salesperson performance', true, 704);

-- -----------------------------------------------------------------------------
-- Suggested roles (fully configurable)
-- -----------------------------------------------------------------------------
insert into public.roles (code, name, description, is_superuser, is_system) values
  ('owner',               'Owner / Super Administrator', 'Full business visibility and configuration', true, true),
  ('general_manager',     'General Manager',        'Runs daily operations across all departments', false, true),
  ('operations_manager',  'Operations Manager',     'Inventory, procurement, imports and documents', false, false),
  ('sales_manager',       'Sales Manager',          'Leads the sales team; approves discounts within limits', false, false),
  ('sales_representative','Sales Representative',   'Works assigned customers, leads, quotations and reservations', false, false),
  ('inventory_manager',   'Inventory Manager',      'Vehicle records, images, inspection and availability', false, false),
  ('procurement_officer', 'Procurement / Import Officer', 'Purchase orders, shipments and import costs', false, false),
  ('finance_officer',     'Finance / Accounts Officer', 'Payments, receivables, payables and expenses', false, false),
  ('document_manager',    'Document Manager',       'Central document repository', false, false),
  ('marketing_officer',   'Marketing Officer',      'Website listings, images and enquiry intake', false, false),
  ('auditor',             'Read-only Auditor',      'Read-only access to records, reports and audit history', false, false);

insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from public.roles r cross join public.permissions p
where r.code = 'general_manager' and p.code <> 'team.roles';

insert into public.role_permissions (role_id, permission_code)
select r.id, x.code from public.roles r
join (values
  ('operations_manager', 'inventory.view'), ('operations_manager', 'inventory.create'), ('operations_manager', 'inventory.edit'),
  ('operations_manager', 'inventory.change_status'), ('operations_manager', 'inventory.archive'), ('operations_manager', 'inventory.images'),
  ('operations_manager', 'inventory.publish'), ('operations_manager', 'procurement.view'), ('operations_manager', 'procurement.manage'),
  ('operations_manager', 'procurement.approve'), ('operations_manager', 'partners.view'), ('operations_manager', 'partners.manage'),
  ('operations_manager', 'costs.view'), ('operations_manager', 'costs.manage'), ('operations_manager', 'documents.view'),
  ('operations_manager', 'documents.upload'), ('operations_manager', 'documents.manage'), ('operations_manager', 'appointments.view_all'),
  ('operations_manager', 'appointments.manage'), ('operations_manager', 'finance.expenses.submit'), ('operations_manager', 'reports.inventory'),

  ('sales_manager', 'inventory.view'), ('sales_manager', 'inventory.pricing'), ('sales_manager', 'inventory.publish'),
  ('sales_manager', 'crm.manage'), ('sales_manager', 'crm.view_all'), ('sales_manager', 'crm.assign'), ('sales_manager', 'crm.merge'),
  ('sales_manager', 'appointments.manage'), ('sales_manager', 'appointments.view_all'),
  ('sales_manager', 'sales.view_all'), ('sales_manager', 'sales.quotations.manage'), ('sales_manager', 'sales.discount.approve'),
  ('sales_manager', 'sales.reservations.manage'), ('sales_manager', 'sales.reservations.approve'),
  ('sales_manager', 'sales.reservations.cancel_any'), ('sales_manager', 'sales.complete'), ('sales_manager', 'sales.deliver'),
  ('sales_manager', 'finance.refunds.request'), ('sales_manager', 'finance.expenses.submit'),
  ('sales_manager', 'documents.view'), ('sales_manager', 'documents.upload'),
  ('sales_manager', 'reports.sales'), ('sales_manager', 'reports.team'), ('sales_manager', 'reports.inventory'),

  ('sales_representative', 'inventory.view'), ('sales_representative', 'crm.manage'),
  ('sales_representative', 'appointments.manage'), ('sales_representative', 'sales.quotations.manage'),
  ('sales_representative', 'sales.reservations.manage'), ('sales_representative', 'documents.upload'),
  ('sales_representative', 'finance.expenses.submit'),

  ('inventory_manager', 'inventory.view'), ('inventory_manager', 'inventory.create'), ('inventory_manager', 'inventory.edit'),
  ('inventory_manager', 'inventory.change_status'), ('inventory_manager', 'inventory.archive'), ('inventory_manager', 'inventory.images'),
  ('inventory_manager', 'procurement.view'), ('inventory_manager', 'partners.view'), ('inventory_manager', 'documents.view'),
  ('inventory_manager', 'documents.upload'), ('inventory_manager', 'appointments.view_all'), ('inventory_manager', 'reports.inventory'),

  ('procurement_officer', 'procurement.view'), ('procurement_officer', 'procurement.manage'), ('procurement_officer', 'partners.view'),
  ('procurement_officer', 'partners.manage'), ('procurement_officer', 'inventory.view'), ('procurement_officer', 'inventory.create'),
  ('procurement_officer', 'inventory.edit'), ('procurement_officer', 'inventory.change_status'), ('procurement_officer', 'costs.view'),
  ('procurement_officer', 'costs.manage'), ('procurement_officer', 'documents.view'), ('procurement_officer', 'documents.upload'),
  ('procurement_officer', 'finance.expenses.submit'), ('procurement_officer', 'reports.inventory'),

  ('finance_officer', 'finance.view'), ('finance_officer', 'finance.payments.record'), ('finance_officer', 'finance.payments.confirm'),
  ('finance_officer', 'finance.expenses.submit'), ('finance_officer', 'finance.refunds.request'), ('finance_officer', 'finance.accounts'),
  ('finance_officer', 'finance.bills'), ('finance_officer', 'costs.view'), ('finance_officer', 'costs.manage'),
  ('finance_officer', 'sales.view_all'), ('finance_officer', 'inventory.view'), ('finance_officer', 'partners.view'),
  ('finance_officer', 'procurement.view'), ('finance_officer', 'documents.view'), ('finance_officer', 'documents.upload'),
  ('finance_officer', 'reports.finance'), ('finance_officer', 'reports.sales'),

  ('document_manager', 'documents.view'), ('document_manager', 'documents.upload'), ('document_manager', 'documents.manage'),
  ('document_manager', 'documents.confidential'), ('document_manager', 'inventory.view'), ('document_manager', 'partners.view'),

  ('marketing_officer', 'inventory.view'), ('marketing_officer', 'inventory.publish'), ('marketing_officer', 'inventory.images'),
  ('marketing_officer', 'crm.manage'), ('marketing_officer', 'documents.view'), ('marketing_officer', 'reports.sales')
) as x(role_code, code) on x.role_code = r.code;

insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from public.roles r cross join public.permissions p
where r.code = 'auditor'
  and (p.code like '%.view' or p.code like '%.view_all' or p.code like 'reports.%'
       or p.code in ('audit.view', 'dashboard.executive'));

-- -----------------------------------------------------------------------------
-- Lookups
-- -----------------------------------------------------------------------------
insert into public.lookups (category, code, label, sort_order, is_system) values
  ('vehicle_condition', 'brand_new', 'Brand New', 10, true),
  ('vehicle_condition', 'reconditioned', 'Reconditioned', 20, true),
  ('vehicle_condition', 'used', 'Used', 30, true),
  ('vehicle_condition', 'other', 'Other', 90, true),
  ('fuel_type', 'petrol', 'Petrol / Octane', 10, true),
  ('fuel_type', 'diesel', 'Diesel', 20, true),
  ('fuel_type', 'hybrid', 'Hybrid', 30, true),
  ('fuel_type', 'plug_in_hybrid', 'Plug-in Hybrid', 40, true),
  ('fuel_type', 'electric', 'Electric', 50, true),
  ('fuel_type', 'cng', 'CNG', 60, true),
  ('transmission', 'automatic', 'Automatic', 10, true),
  ('transmission', 'manual', 'Manual', 20, true),
  ('transmission', 'cvt', 'CVT', 30, true),
  ('transmission', 'dct', 'Dual-clutch', 40, true),
  ('drivetrain', 'fwd', 'Front-wheel drive', 10, true),
  ('drivetrain', 'rwd', 'Rear-wheel drive', 20, true),
  ('drivetrain', 'awd', 'All-wheel drive', 30, true),
  ('drivetrain', 'four_wd', '4WD', 40, true),
  ('body_type', 'sedan', 'Sedan', 10, true),
  ('body_type', 'suv', 'SUV', 20, true),
  ('body_type', 'mpv', 'MPV / Luxury Van', 30, true),
  ('body_type', 'hatchback', 'Hatchback', 40, true),
  ('body_type', 'pickup', 'Pickup', 50, true),
  ('body_type', 'coupe', 'Coupé', 60, true),
  ('body_type', 'convertible', 'Convertible', 70, true),
  ('body_type', 'wagon', 'Wagon', 80, true),
  ('body_type', 'microbus', 'Microbus', 90, true),
  ('body_type', 'other', 'Other', 99, true),
  ('lead_source', 'facebook', 'Facebook', 10, true),
  ('lead_source', 'instagram', 'Instagram', 20, true),
  ('lead_source', 'website', 'Website', 30, true),
  ('lead_source', 'whatsapp', 'WhatsApp', 40, true),
  ('lead_source', 'telephone', 'Telephone', 50, true),
  ('lead_source', 'walk_in', 'Showroom walk-in', 60, true),
  ('lead_source', 'referral', 'Referral', 70, true),
  ('lead_source', 'existing_customer', 'Existing customer', 80, true),
  ('lead_source', 'other', 'Other', 99, true),
  ('lead_loss_reason', 'price', 'Price / budget', 10, true),
  ('lead_loss_reason', 'bought_elsewhere', 'Bought elsewhere', 20, true),
  ('lead_loss_reason', 'financing', 'Financing not arranged', 30, true),
  ('lead_loss_reason', 'vehicle_unavailable', 'Vehicle not available', 40, true),
  ('lead_loss_reason', 'changed_mind', 'Changed plans', 50, true),
  ('lead_loss_reason', 'no_response', 'No response', 60, true),
  ('lead_loss_reason', 'other', 'Other', 99, true),
  ('communication_channel', 'phone', 'Phone call', 10, true),
  ('communication_channel', 'whatsapp', 'WhatsApp', 20, true),
  ('communication_channel', 'email', 'Email', 30, true),
  ('communication_channel', 'in_person', 'In person', 40, true),
  ('communication_channel', 'sms', 'SMS', 50, true),
  ('cost_category', 'purchase_price', 'Purchase price', 10, true),
  ('cost_category', 'shipping', 'Shipping / freight', 20, true),
  ('cost_category', 'insurance', 'Insurance', 30, true),
  ('cost_category', 'customs_duty', 'Customs & duty', 40, true),
  ('cost_category', 'port_handling', 'Port & handling', 50, true),
  ('cost_category', 'clearing_agent', 'Clearing agent', 55, true),
  ('cost_category', 'transport', 'Transportation', 60, true),
  ('cost_category', 'inspection', 'Inspection', 70, true),
  ('cost_category', 'repair', 'Repair', 80, true),
  ('cost_category', 'refurbishment', 'Refurbishment / detailing', 90, true),
  ('cost_category', 'registration', 'Registration', 100, true),
  ('cost_category', 'other', 'Other allocated cost', 199, true),
  ('expense_category', 'vehicle_cost', 'Vehicle-related cost', 10, true),
  ('expense_category', 'office', 'Office expense', 20, true),
  ('expense_category', 'rent', 'Rent', 30, true),
  ('expense_category', 'utilities', 'Utilities', 40, true),
  ('expense_category', 'marketing', 'Marketing', 50, true),
  ('expense_category', 'salaries', 'Salaries & wages', 60, true),
  ('expense_category', 'employee', 'Employee-related', 70, true),
  ('expense_category', 'professional_fees', 'Professional fees', 80, true),
  ('expense_category', 'bank_charges', 'Bank charges', 90, true),
  ('expense_category', 'maintenance', 'Repair & maintenance (premises)', 100, true),
  ('expense_category', 'other', 'Other', 199, true),
  ('payment_method', 'cash', 'Cash', 10, true),
  ('payment_method', 'bank_transfer', 'Bank transfer', 20, true),
  ('payment_method', 'cheque', 'Cheque', 30, true),
  ('payment_method', 'pay_order', 'Pay order', 40, true),
  ('payment_method', 'mfs', 'Mobile financial service', 50, true),
  ('payment_method', 'card', 'Card', 60, true),
  ('payment_method', 'other', 'Other', 99, true),
  ('partner_type', 'vehicle_supplier', 'Vehicle supplier', 10, true),
  ('partner_type', 'import_agent', 'Import agent', 20, true),
  ('partner_type', 'shipping', 'Shipping partner', 30, true),
  ('partner_type', 'clearing_agent', 'Clearing & forwarding agent', 40, true),
  ('partner_type', 'inspection', 'Inspection service', 50, true),
  ('partner_type', 'logistics', 'Logistics provider', 60, true),
  ('partner_type', 'financial_institution', 'Financial institution', 70, true),
  ('partner_type', 'other', 'Other partner', 99, true),
  ('document_category', 'purchase', 'Vehicle purchase document', 10, true),
  ('document_category', 'import', 'Import document', 20, true),
  ('document_category', 'auction_report', 'Auction report / sheet', 30, true),
  ('document_category', 'shipping', 'Shipping document', 40, true),
  ('document_category', 'customs', 'Customs document', 50, true),
  ('document_category', 'registration', 'Registration document', 60, true),
  ('document_category', 'insurance', 'Insurance', 70, true),
  ('document_category', 'inspection', 'Inspection report', 80, true),
  ('document_category', 'supplier_agreement', 'Supplier agreement', 90, true),
  ('document_category', 'quotation', 'Customer quotation', 100, true),
  ('document_category', 'sales_agreement', 'Sales agreement', 110, true),
  ('document_category', 'payment_receipt', 'Payment receipt', 120, true),
  ('document_category', 'delivery_receipt', 'Delivery receipt', 130, true),
  ('document_category', 'customer_identity', 'Customer identification', 140, true),
  ('document_category', 'business', 'Business document', 150, true),
  ('document_category', 'other', 'Other', 199, true);

-- -----------------------------------------------------------------------------
-- Vehicle status lifecycle and allowed manual transitions
-- -----------------------------------------------------------------------------
insert into public.vehicle_statuses (code, label, stage, sort_order, is_sellable, workflow_only, is_system, tone) values
  ('draft',             'Draft',              'pipeline',  10, false, false, true, 'muted'),
  ('sourcing',          'Sourcing',           'pipeline',  20, false, false, true, 'info'),
  ('ordered',           'Ordered',            'pipeline',  30, false, false, true, 'info'),
  ('in_transit',        'In Transit',         'pipeline',  40, false, false, true, 'progress'),
  ('arrived',           'Arrived at Port',    'pipeline',  50, false, false, true, 'progress'),
  ('customs_clearance', 'Customs Clearance',  'pipeline',  60, false, false, true, 'warning'),
  ('received',          'Received',           'stock',     70, false, false, true, 'neutral'),
  ('under_inspection',  'Under Inspection',   'stock',     80, false, false, true, 'warning'),
  ('ready_for_sale',    'Ready for Sale',     'stock',     90, true,  false, true, 'success'),
  ('reserved',          'Reserved',           'committed', 100, false, true, true, 'accent'),
  ('sold',              'Sold',               'closed',    110, false, true, true, 'neutral'),
  ('delivered',         'Delivered',          'closed',    120, false, true, true, 'muted'),
  ('archived',          'Archived',           'closed',    130, false, false, true, 'muted');

insert into public.vehicle_status_transitions (from_status, to_status) values
  ('draft', 'sourcing'), ('draft', 'ordered'), ('draft', 'received'), ('draft', 'archived'),
  ('sourcing', 'ordered'), ('sourcing', 'draft'), ('sourcing', 'archived'),
  ('ordered', 'in_transit'), ('ordered', 'received'), ('ordered', 'archived'),
  ('in_transit', 'arrived'),
  ('arrived', 'customs_clearance'), ('arrived', 'received'),
  ('customs_clearance', 'received'),
  ('received', 'under_inspection'), ('received', 'ready_for_sale'),
  ('under_inspection', 'ready_for_sale'), ('under_inspection', 'received'),
  ('ready_for_sale', 'under_inspection'), ('ready_for_sale', 'archived'),
  ('delivered', 'archived');

-- -----------------------------------------------------------------------------
-- Sales pipeline stages
-- -----------------------------------------------------------------------------
insert into public.lead_stages (code, label, sort_order, outcome, probability, is_system) values
  ('new',            'New',              10, 'open', 5,   true),
  ('contacted',      'Contacted',        20, 'open', 15,  true),
  ('qualified',      'Qualified',        30, 'open', 25,  true),
  ('showroom_visit', 'Showroom Visit',   40, 'open', 40,  true),
  ('test_drive',     'Test Drive',       50, 'open', 50,  true),
  ('quotation_sent', 'Quotation Sent',   60, 'open', 60,  true),
  ('negotiation',    'Negotiation',      70, 'open', 70,  true),
  ('reserved',       'Reserved',         80, 'open', 85,  true),
  ('won',            'Won',              90, 'won',  100, true),
  ('lost',           'Lost',            100, 'lost', 0,   true);
