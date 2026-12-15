/** EPIC-F003 — Application shell public exports. */

export {
  AUX_ROUTES,
  INVESTOR_NAV_SECTIONS,
  ROUTE_REGISTRY,
  SECTION_LABELS,
  SHELL_NAV,
  breadcrumbsForPath,
  canAccessNavItem,
  filterShellNav,
  getAdminNavigation,
  getInvestorNavigation,
  groupShellNav,
  isActivePath,
  searchableRoutes,
  type BreadcrumbCrumb,
  type InvestorNavSection,
  type InvestorNavSectionId,
  type NavPermissionRule,
  type RouteMeta,
  type ShellNavIconId,
  type ShellNavItem,
} from "./navigationRegistry";

export { useUiStore, type NavHistoryEntry } from "./uiStore";
