import type { NavGroup } from "~/components/side-nav";
import { ADMIN, FINANCE, VOLUNTEER, type Role } from "~/lib/auth";

export const WORKSPACES: (NavGroup & { roles: Role[] })[] = [
  {
    title: "Finance operations",
    roles: FINANCE,
    items: [
      { href: "/staff/donations", label: "Donations", icon: "card" },
      { href: "/staff/review", label: "Offline giving review", icon: "inbox" },
      { href: "/staff/refunds", label: "Refunds", icon: "refresh" },
      { href: "/staff/disputes", label: "Disputes", icon: "alert" },
      { href: "/staff/recurring", label: "Recurring giving", icon: "repeat" },
      { href: "/staff/receipts", label: "Tax receipts", icon: "file" },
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
      { href: "/staff/shifts", label: "Volunteer administration", icon: "hand" },
    ],
  },
  {
    title: "Portal administration",
    roles: ADMIN,
    items: [
      { href: "/staff/organizations", label: "Organizations", icon: "building" },
      { href: "/staff/campaigns", label: "Campaigns", icon: "megaphone" },
      { href: "/staff/preferences", label: "Donation preferences", icon: "settings" },
      { href: "/staff/matching", label: "Donor matching", icon: "merge" },
      { href: "/staff/team", label: "Users & roles", icon: "shield" },
      { href: "/staff/templates", label: "Email wording", icon: "file" },
      { href: "/staff/messages", label: "Email delivery", icon: "mail" },
      { href: "/staff/integrations", label: "Integrations", icon: "link" },
      { href: "/staff/audit", label: "Audit log", icon: "list" },
    ],
  },
];
