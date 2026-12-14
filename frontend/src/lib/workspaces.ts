import type { NavGroup } from "~/components/side-nav";
import { ADMIN, FINANCE, VOLUNTEER, type Role } from "~/lib/auth";

export const WORKSPACES: (NavGroup & { roles: Role[] })[] = [
  {
    title: "Finance operations",
    roles: FINANCE,
    items: [
      { href: "/staff/donations", label: "Donations", icon: "card" },
      { href: "/staff/review", label: "Offline giving review", icon: "inbox" },
      { href: "/staff/recurring", label: "Recurring plans", icon: "repeat" },
      { href: "/staff/receipts", label: "Receipts & statements", icon: "file" },
      { href: "/staff/reconciliation", label: "Reconciliation", icon: "scale" },
      { href: "/staff/reports", label: "Reports", icon: "chart" },
      { href: "/staff/donors", label: "Donors", icon: "users" },
    ],
  },
  {
    title: "Volunteer management",
    roles: VOLUNTEER,
    items: [
      { href: "/staff/events", label: "Events", icon: "calendar" },
      { href: "/staff/shifts", label: "Shifts & rosters", icon: "hand" },
    ],
  },
  {
    title: "Portal administration",
    roles: ADMIN,
    items: [
      { href: "/staff/organizations", label: "Organizations", icon: "building" },
      { href: "/staff/campaigns", label: "Campaigns", icon: "megaphone" },
      { href: "/staff/matching", label: "Donor matching", icon: "merge" },
      { href: "/staff/team", label: "Users & roles", icon: "shield" },
      { href: "/staff/templates", label: "Message templates", icon: "mail" },
      { href: "/staff/integrations", label: "Integrations", icon: "link" },
      { href: "/staff/audit", label: "Audit log", icon: "list" },
    ],
  },
];
