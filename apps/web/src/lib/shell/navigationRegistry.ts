/** Navigation registry, RBAC filtering, breadcrumbs, and command palette routes. */

export type ShellNavIconId =
  | "dashboard"
  | "analysis"
  | "portfolio"
  | "research"
  | "reports"
  | "admin"
  | "settings"
  | "profile"
  | "compare"
  | "copilot";

export type ShellNavSection =
  | "overview"
  | "research"
  | "workspace"
  | "governance"
  | "account";

export type ShellNavItem = {
  id: string;
  href: string;
  label: string;
  icon: ShellNavIconId;
  section: ShellNavSection;
  description?: string;
  keywords?: string;
  requiredPermissions?: string[];
  requiredRoles?: string[];
  children?: ShellNavItem[];
};

export type SearchableRoute = {
  id: string;
  path: string;
  title: string;
  description?: string;
  keywords?: string;
  group?: string;
};

export type BreadcrumbCrumb = {
  href: string;
  label: string;
};

export const SHELL_NAV: ShellNavItem[] = [
  {
    id: "dashboard",
    href: "/dashboard",
    label: "Dashboard",
    icon: "dashboard",
    section: "overview",
    description: "Institutional overview and shortcuts",
    keywords: "home overview kpis",
  },
  {
    id: "analysis",
    href: "/analysis",
    label: "Company Analysis",
    icon: "analysis",
    section: "research",
    description: "Evidence-backed equity research",
    keywords: "valuation moat buffett financial strength",
  },
  {
    id: "portfolio",
    href: "/portfolio",
    label: "Portfolio",
    icon: "portfolio",
    section: "research",
    description: "Portfolio intelligence and holdings",
    keywords: "holdings allocation risk watchlist",
  },
  {
    id: "research",
    href: "/research",
    label: "Research Workspace",
    icon: "research",
    section: "research",
    description: "Research objects, institutional reports, and canvas",
    keywords: "research library hub archive canvas",
    children: [
      {
        id: "research-institutional",
        href: "/research/institutional",
        label: "Research Reports",
        icon: "reports",
        section: "research",
        description: "RS-001 to RS-010 institutional reports",
        keywords: "institutional report ratings buffett",
      },
      {
        id: "research-canvas",
        href: "/research/canvas",
        label: "Research Canvas",
        icon: "research",
        section: "research",
        description: "Notes, timeline, and deep links",
        keywords: "canvas notebook thesis",
      },
      {
        id: "research-intelligence",
        href: "/research/intelligence",
        label: "Research Intelligence",
        icon: "research",
        section: "research",
        description: "Validation, calibration, and coverage timeline",
        keywords: "calibration accuracy snapshots",
      },
    ],
  },
  {
    id: "reports",
    href: "/reports",
    label: "Reports",
    icon: "reports",
    section: "workspace",
    description: "Recent saved report IDs",
    keywords: "pdf export history",
  },
  {
    id: "compare",
    href: "/compare",
    label: "Compare",
    icon: "compare",
    section: "workspace",
    description: "Peer and multi-company comparison",
    keywords: "peers comparison scorecard",
  },
  {
    id: "copilot",
    href: "/copilot",
    label: "Copilot",
    icon: "copilot",
    section: "workspace",
    description: "Research explanations backed by pipeline evidence",
    keywords: "ai chat assistant committee",
  },
  {
    id: "admin",
    href: "/admin",
    label: "Admin",
    icon: "admin",
    section: "governance",
    description: "RBAC, audit logs, and control center",
    keywords: "users roles audit control center",
    requiredPermissions: [
      "manage_users",
      "manage_roles",
      "configure_platform",
      "view_audit",
    ],
    requiredRoles: ["administrator", "super_admin", "admin"],
  },
  {
    id: "settings",
    href: "/settings",
    label: "Settings",
    icon: "settings",
    section: "account",
    description: "Appearance, workspace, and accessibility preferences",
    keywords: "theme preferences density contrast",
  },
  {
    id: "profile",
    href: "/profile",
    label: "Profile",
    icon: "profile",
    section: "account",
    description: "Account identity and saved analyses",
    keywords: "account session saved",
  },
];

const SECTION_LABELS: Record<ShellNavSection, string> = {
  overview: "Overview",
  research: "Research",
  workspace: "Workspace",
  governance: "Governance",
  account: "Account",
};

export function canAccessNavItem(
  item: ShellNavItem,
  permissions: readonly string[] = [],
  roles: readonly string[] = [],
): boolean {
  const reqPerms = item.requiredPermissions ?? [];
  const reqRoles = item.requiredRoles ?? [];
  if (reqPerms.length === 0 && reqRoles.length === 0) return true;

  const permSet = new Set(permissions.map((p) => p.toLowerCase()));
  const roleSet = new Set(roles.map((r) => r.toLowerCase()));

  if (roleSet.has("super_admin")) return true;
  if (reqPerms.some((p) => permSet.has(p.toLowerCase()))) return true;
  if (reqRoles.some((r) => roleSet.has(r.toLowerCase()))) return true;
  return false;
}

export function filterShellNav(
  permissions: readonly string[] = [],
  roles: readonly string[] = [],
): ShellNavItem[] {
  return SHELL_NAV.filter((item) =>
    canAccessNavItem(item, permissions, roles),
  ).map((item) => ({
    ...item,
    children: item.children?.filter((child) =>
      canAccessNavItem(child, permissions, roles),
    ),
  }));
}

export function groupShellNav(
  items: ShellNavItem[],
): { id: ShellNavSection; label: string; items: ShellNavItem[] }[] {
  const order: ShellNavSection[] = [
    "overview",
    "research",
    "workspace",
    "governance",
    "account",
  ];
  return order
    .map((section) => ({
      id: section,
      label: SECTION_LABELS[section],
      items: items.filter((item) => item.section === section),
    }))
    .filter((group) => group.items.length > 0);
}

export function isActivePath(pathname: string, href: string): boolean {
  if (!pathname || !href) return false;
  if (pathname === href) return true;
  if (href === "/") return pathname === "/";
  return pathname.startsWith(`${href}/`);
}

const ROUTE_LABEL_MAP: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/analysis": "Company Analysis",
  "/analysis/compare": "Comparison",
  "/companies": "Companies",
  "/compare": "Compare",
  "/screening": "Screening",
  "/portfolio": "Portfolio",
  "/portfolio/intelligence": "Portfolio Intelligence",
  "/research": "Research Workspace",
  "/research/institutional": "Research Reports",
  "/research/canvas": "Research Canvas",
  "/research/intelligence": "Research Intelligence",
  "/research/workspace": "Institutional Research Workspace",
  "/reports": "Reports",
  "/copilot": "Copilot",
  "/advisor": "Advisor",
  "/admin": "Admin",
  "/settings": "Settings",
  "/profile": "Profile",
  "/diagnostics": "Diagnostics",
  "/docs": "Documentation",
};

function titleizeSegment(segment: string): string {
  return decodeURIComponent(segment)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function breadcrumbsForPath(pathname: string): BreadcrumbCrumb[] {
  const clean = pathname.split("?")[0] || "/";
  const crumbs: BreadcrumbCrumb[] = [{ href: "/", label: "Home" }];
  if (clean === "/") return crumbs;

  const segments = clean.split("/").filter(Boolean);
  let running = "";
  for (const seg of segments) {
    running += `/${seg}`;
    const label = ROUTE_LABEL_MAP[running] ?? titleizeSegment(seg);
    crumbs.push({ href: running, label });
  }
  return crumbs;
}

export function searchableRoutes(
  permissions: readonly string[] = [],
  roles: readonly string[] = [],
): SearchableRoute[] {
  const nav = filterShellNav(permissions, roles);
  const routes: SearchableRoute[] = [];
  for (const item of nav) {
    routes.push({
      id: item.id,
      path: item.href,
      title: item.label,
      description: item.description,
      keywords: item.keywords,
      group: SECTION_LABELS[item.section],
    });
    for (const child of item.children ?? []) {
      routes.push({
        id: child.id,
        path: child.href,
        title: child.label,
        description: child.description,
        keywords: child.keywords,
        group: SECTION_LABELS[child.section],
      });
    }
  }
  return routes;
}
