import type { Permission } from "@/lib/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  any: Permission[];
  badge?: "approvals";
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sidebar structure; items are shown only to users holding one of `any`. */
export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard", any: [] }],
  },
  {
    label: "Inventory & Imports",
    items: [
      { href: "/inventory", label: "Vehicles", icon: "car", any: ["inventory.view"] },
      { href: "/procurement", label: "Procurement", icon: "ship", any: ["procurement.view"] },
      { href: "/partners", label: "Partners", icon: "handshake", any: ["partners.view"] },
    ],
  },
  {
    label: "Sales & CRM",
    items: [
      { href: "/crm/leads", label: "Leads & Pipeline", icon: "kanban", any: ["crm.manage", "crm.view_all"] },
      { href: "/crm/customers", label: "Customers", icon: "users", any: ["crm.manage", "crm.view_all"] },
      { href: "/appointments", label: "Appointments", icon: "calendar", any: ["appointments.manage", "appointments.view_all"] },
      { href: "/sales/quotations", label: "Quotations", icon: "file", any: ["sales.quotations.manage", "sales.view_all", "finance.view"] },
      { href: "/sales/reservations", label: "Reservations", icon: "bookmark", any: ["sales.reservations.manage", "sales.view_all", "finance.view"] },
      { href: "/sales/deals", label: "Sales & Delivery", icon: "key", any: ["sales.complete", "sales.view_all", "finance.view", "sales.quotations.manage"] },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/finance", label: "Payments", icon: "receipt", any: ["finance.view", "finance.payments.record"] },
      { href: "/finance/receivables", label: "Receivables & Payables", icon: "scale", any: ["finance.view"] },
      { href: "/finance/expenses", label: "Expenses", icon: "wallet", any: ["finance.view", "finance.expenses.submit"] },
    ],
  },
  {
    label: "Control",
    items: [
      { href: "/approvals", label: "Approvals", icon: "check", any: [], badge: "approvals" },
      { href: "/reports", label: "Reports", icon: "chart", any: ["reports.inventory", "reports.sales", "reports.finance", "reports.profitability", "reports.team"] },
      { href: "/documents", label: "Documents", icon: "folder", any: ["documents.view", "documents.manage"] },
      { href: "/audit", label: "Audit History", icon: "scroll", any: ["audit.view"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/settings/team", label: "Team & Roles", icon: "shield", any: ["team.manage", "team.roles"] },
      { href: "/settings", label: "Settings", icon: "settings", any: ["settings.manage"] },
    ],
  },
];

export const BREADCRUMB_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  inventory: "Vehicles",
  new: "New",
  edit: "Edit",
  procurement: "Procurement",
  "purchase-orders": "Purchase Orders",
  shipments: "Shipments",
  partners: "Partners",
  crm: "CRM",
  leads: "Leads",
  customers: "Customers",
  appointments: "Appointments",
  sales: "Sales",
  quotations: "Quotations",
  reservations: "Reservations",
  deals: "Sales & Delivery",
  finance: "Finance",
  receivables: "Receivables & Payables",
  expenses: "Expenses",
  approvals: "Approvals",
  reports: "Reports",
  documents: "Documents",
  audit: "Audit History",
  settings: "Settings",
  team: "Team & Roles",
  print: "Print",
};
