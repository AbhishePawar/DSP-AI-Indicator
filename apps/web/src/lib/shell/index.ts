/** Shell navigation and UI state exports. */

export {
  SHELL_NAV,
  breadcrumbsForPath,
  canAccessNavItem,
  filterShellNav,
  groupShellNav,
  isActivePath,
  searchableRoutes,
  type BreadcrumbCrumb,
  type SearchableRoute,
  type ShellNavIconId,
  type ShellNavItem,
  type ShellNavSection,
} from "./navigationRegistry";

export { useUiStore, type ShellPageEntry } from "./uiStore";
