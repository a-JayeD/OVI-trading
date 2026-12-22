"use client";

import {
  BarChart3, Bell, BookmarkCheck, CalendarClock, Car, CheckSquare, ChevronLeft, ChevronRight, FileText,
  FolderLock, Handshake, KanbanSquare, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon, Moon, Receipt,
  Scale, ScrollText, Search, Settings, Shield, Ship, Sun, Users, Wallet, X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { relative } from "@/lib/format";
import { Avatar, cn } from "../ui/primitives";
import { Menu, MenuItem, MenuLabel, MenuSeparator, Toaster } from "../ui/interactive";
import { CommandSearch } from "./command-search";
import { BREADCRUMB_LABELS, type NavGroup } from "./nav";

const ICONS: Record<string, typeof Car> = {
  dashboard: LayoutDashboard, car: Car, ship: Ship, handshake: Handshake, kanban: KanbanSquare, users: Users,
  calendar: CalendarClock, file: FileText, bookmark: BookmarkCheck, key: KeyRound, receipt: Receipt, scale: Scale,
  wallet: Wallet, check: CheckSquare, chart: BarChart3, folder: FolderLock, scroll: ScrollText, shield: Shield,
  settings: Settings,
};

export interface ShellNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
  priority: string;
}

export interface ShellProps {
  nav: NavGroup[];
  productName: string;
  companyName: string;
  user: { name: string; email: string; roles: string[] };
  demo: boolean;
  approvalsCount: number;
  notifications: ShellNotification[];
  unreadCount: number;
  signOutAction: () => Promise<void>;
  markReadAction: () => Promise<void>;
  children: ReactNode;
}

function Brand({ productName, companyName, compact }: { productName: string; companyName: string; compact?: boolean }) {
  return (
    <Link href="/dashboard" className="flex items-center gap-3 px-1">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gold/50 bg-[#1b1d20]">
        <span className="font-display text-[22px] leading-none font-semibold text-gold">O</span>
      </span>
      {!compact && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-extrabold tracking-[0.22em] text-sidebar-ink">{productName.toUpperCase()}</span>
          <span className="block truncate text-[11px] text-sidebar-ink-2">{companyName}</span>
        </span>
      )}
    </Link>
  );
}

function NavLinks({
  nav, approvalsCount, collapsed, onNavigate,
}: { nav: NavGroup[]; approvalsCount: number; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const allHrefs = nav.flatMap((g) => g.items.map((i) => i.href));
  const isActive = (href: string) => {
    if (pathname === href) return true;
    if (!pathname.startsWith(href + "/")) return false;
    // Prefer the most specific matching item (e.g. /finance/expenses over /finance).
    return !allHrefs.some((h) => h !== href && h.startsWith(href + "/") && (pathname === h || pathname.startsWith(h + "/")));
  };
  return (
    <nav className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 pb-6" aria-label="Main">
      {nav.map((group) => (
        <div key={group.label}>
          {!collapsed && (
            <div className="px-3 pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-sidebar-ink-2/80">{group.label}</div>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = ICONS[item.icon] ?? LayoutDashboard;
              const active = isActive(item.href);
              const badge = item.badge === "approvals" && approvalsCount > 0 ? approvalsCount : null;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                      active ? "bg-sidebar-2 text-white" : "text-sidebar-ink/75 hover:bg-sidebar-2/70 hover:text-white",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r bg-gold" />}
                    <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-gold" : "text-sidebar-ink-2 group-hover:text-sidebar-ink")} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {badge !== null && (
                      <span className={cn(
                        "rounded-full bg-gold px-1.5 text-[11px] font-bold text-[#111315]",
                        collapsed ? "absolute top-1 right-1 h-4 min-w-4 text-[10px] leading-4" : "ml-auto",
                      )}>
                        {badge}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);
  const crumbs = parts.map((p, i) => ({
    href: "/" + parts.slice(0, i + 1).join("/"),
    label: BREADCRUMB_LABELS[p] ?? (/^[0-9a-f-]{20,}$/i.test(p) ? "Details" : decodeURIComponent(p)),
  }));
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] md:flex">
      {crumbs.map((c, i) => (
        <span key={c.href} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-4" />}
          {i === crumbs.length - 1 ? (
            <span className="truncate font-semibold text-ink">{c.label}</span>
          ) : (
            <Link href={c.href} className="truncate text-ink-3 hover:text-ink">{c.label}</Link>
          )}
        </span>
      ))}
    </nav>
  );
}

/** Subscribes to the <html> class list so the toggle reflects the pre-paint theme script. */
function useDarkMode(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mo = new MutationObserver(cb);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      return () => mo.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

/** A boolean preference persisted in localStorage, safe for server rendering. */
function useStoredFlag(key: string, on: string): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      window.addEventListener("ovi-pref", cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener("ovi-pref", cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => localStorage.getItem(key) === on,
    () => false,
  );
  const set = (v: boolean) => {
    try {
      localStorage.setItem(key, v ? on : "off");
    } catch {}
    window.dispatchEvent(new Event("ovi-pref"));
  };
  return [value, set];
}

function ThemeToggle() {
  const dark = useDarkMode();
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("ovi-theme", next ? "dark" : "light");
    } catch {}
  };
  return (
    <button
      onClick={toggle}
      className="rounded-lg p-2 text-ink-3 hover:bg-surface-3 hover:text-ink"
      aria-label={dark ? "Switch to light workspace" : "Switch to executive dark mode"}
      title={dark ? "Light workspace" : "Executive dark mode"}
    >
      {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}

function Notifications({ items, unread, markRead }: { items: ShellNotification[]; unread: number; markRead: () => Promise<void> }) {
  return (
    <Menu
      trigger={
        <button className="relative rounded-lg p-2 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label={`Notifications (${unread} unread)`}>
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-[#111315]">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      }
    >
      <div className="w-[min(92vw,360px)]">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-sm font-bold text-ink">Notifications</span>
          {unread > 0 && (
            <button onClick={() => markRead()} className="text-xs font-semibold text-gold-ink hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <MenuSeparator />
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-[13px] text-ink-3">You&apos;re all caught up.</p>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto">
            {items.map((n) => (
              <MenuItem key={n.id} onSelect={() => n.link && (window.location.href = n.link)}>
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 self-start rounded-full", n.read ? "bg-transparent" : n.priority === "high" ? "bg-[var(--tone-danger)]" : "bg-gold")} />
                <span className="min-w-0">
                  <span className={cn("block text-[13px] leading-snug", n.read ? "text-ink-3" : "font-semibold text-ink")}>{n.title}</span>
                  {n.body && <span className="block truncate text-xs text-ink-3">{n.body}</span>}
                  <span className="block text-[11px] text-ink-4">{relative(n.createdAt)}</span>
                </span>
              </MenuItem>
            ))}
          </div>
        )}
      </div>
    </Menu>
  );
}

export function AppShell(props: ShellProps) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useStoredFlag("ovi-sidebar", "collapsed");
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleCollapsed = () => setCollapsed(!collapsed);

  return (
    <div className="flex min-h-dvh">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar transition-[width] duration-200 lg:flex",
          collapsed ? "w-[76px]" : "w-[260px]",
        )}
      >
        <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "px-5")}>
          <Brand productName={props.productName} companyName={props.companyName} compact={collapsed} />
        </div>
        <div className="mx-5 mb-4 h-px gold-rule opacity-40" />
        <NavLinks nav={props.nav} approvalsCount={props.approvalsCount} collapsed={collapsed} />
        <button
          onClick={toggleCollapsed}
          className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium text-sidebar-ink-2 hover:bg-sidebar-2 hover:text-sidebar-ink"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <><ChevronLeft className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>

      {/* Mobile drawer */}
      <RDialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <RDialog.Portal>
          <RDialog.Overlay className="fixed inset-0 z-50 bg-black/50 lg:hidden" />
          <RDialog.Content className="fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-sidebar lg:hidden">
            <RDialog.Title className="sr-only">Navigation</RDialog.Title>
            <RDialog.Description className="sr-only">Main navigation menu</RDialog.Description>
            <div className="flex h-16 items-center justify-between px-5">
              <Brand productName={props.productName} companyName={props.companyName} />
              <RDialog.Close className="rounded-md p-1.5 text-sidebar-ink-2 hover:text-white" aria-label="Close menu">
                <X className="h-5 w-5" />
              </RDialog.Close>
            </div>
            <NavLinks nav={props.nav} approvalsCount={props.approvalsCount} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </RDialog.Content>
        </RDialog.Portal>
      </RDialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        {props.demo && (
          <div className="no-print flex items-center justify-center gap-2 bg-[#25282b] px-4 py-1.5 text-center text-[12px] font-medium text-[#e9e5dc]">
            <span className="rounded bg-gold px-1.5 py-px text-[10px] font-extrabold tracking-wider text-[#111315]">DEMO</span>
            Demonstration environment — all customers, vehicles, transactions and figures are synthetic sample data.
          </div>
        )}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-canvas/85 px-4 backdrop-blur-md sm:px-6">
          <button onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-ink-2 hover:bg-surface-3 lg:hidden" aria-label="Open menu">
            <MenuIcon className="h-5 w-5" />
          </button>
          <Breadcrumbs />
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <CommandSearch
              trigger={
                <button className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-3 shadow-[var(--shadow-card)] hover:border-line-strong sm:w-64">
                  <Search className="h-4 w-4" />
                  <span className="hidden truncate whitespace-nowrap sm:inline">Search vehicles, customers…</span>
                  <kbd className="ml-auto hidden rounded border border-line bg-surface-2 px-1.5 text-[10px] font-semibold text-ink-4 sm:inline">Ctrl K</kbd>
                </button>
              }
            />
            <ThemeToggle />
            <Notifications items={props.notifications} unread={props.unreadCount} markRead={props.markReadAction} />
            <Menu
              trigger={
                <button className="ml-1 flex items-center gap-2 rounded-lg p-1 hover:bg-surface-3" aria-label="Account menu">
                  <Avatar name={props.user.name} size={32} />
                </button>
              }
            >
              <MenuLabel>Signed in as</MenuLabel>
              <div className="px-2.5 pb-2">
                <p className="text-sm font-semibold text-ink">{props.user.name}</p>
                <p className="text-xs text-ink-3">{props.user.email}</p>
                <p className="mt-1 text-xs text-gold-ink">{props.user.roles.join(", ") || "No role assigned"}</p>
              </div>
              <MenuSeparator />
              {!props.demo && (
                <MenuItem onSelect={() => router.push("/auth/set-password")}>
                  <KeyRound className="h-4 w-4" /> Change password
                </MenuItem>
              )}
              <MenuItem onSelect={() => props.signOutAction()}>
                <LogOut className="h-4 w-4" /> Sign out
              </MenuItem>
            </Menu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{props.children}</main>
      </div>
      <Toaster />
    </div>
  );
}
