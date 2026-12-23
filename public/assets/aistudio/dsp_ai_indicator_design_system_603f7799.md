---
name: "DSP AI Indicator Design System"
description: "Institutional-grade, conversation-first financial research design system balancing editorial clarity with analytical precision across light and dark themes."
---

## Overview

DSP AI Indicator is built on the philosophy **Complex Analysis. Made Simple.** The visual language pairs editorial authority with analytical precision: generous breathing room, crisp tabular numbers in INR, restrained tonal layering, and a dual-theme architecture that feels equally trustworthy in daylight research sessions and late-night market reviews.

- **Brand Personality:** Authoritative, composed, transparent, and effortless.
- **Target Audience:** Individual Indian investors seeking clarity alongside institutional-grade analysts evaluating equities, banks, NBFCs, REITs, InvITs, mutual funds, ETFs, and fixed income.
- **Design Style:** Editorial Minimalism paired with Institutional Fintech clarity—no decorative gradients, no neon glow blobs, and no dashboard clutter.

## Colors

The color system preserves the core DSP AI Indicator brand identity—**Primary Navy** (`#14243B`), **Teal** (`#116C70`), **Gold Accent** (`#C8A24A`), and **Dark-Mode Teal** (`#2DD4BF`)—expanded into contrast-compliant light and dark surface hierarchies.

- **Primary Navy (`#14243B`):** Anchors institutional trust, primary actions in light mode, and brand headers.
- **Teal (`#116C70`) & Dark-Mode Teal (`#2DD4BF`):** Signals active research modes, verified evidence states, and interactive analytical highlights.
- **Gold Accent (`#C8A24A`):** Used sparingly for Buffett-style quality distinctions, high-conviction scorecards, and premium membership badges.
- **Surfaces:** Light mode steps from `#F8F9FF` (`surface`) to `#FFFFFF` (`surface-container-lowest`) and `#EFF4FF` (`surface-container-low`). Dark mode uses deep navy neutrals (`#031427` to `#1B2B3F`), never pure `#000000`.

```yaml
colors:
  primary-navy: "#14243B"
  teal: "#116C70"
  gold-accent: "#C8A24A"
  dark-mode-teal: "#2DD4BF"
  success: "#0F766E"
  on-success: "#FFFFFF"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  light:
    primary: "#14243B"
    on-primary: "#FFFFFF"
    primary-container: "#D5E3FF"
    on-primary-container: "#0B1C32"
    secondary: "#116C70"
    on-secondary: "#FFFFFF"
    secondary-container: "#A3F0F4"
    on-secondary-container: "#003739"
    tertiary: "#785A00"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#FFEFD3"
    on-tertiary-container: "#251A00"
    error: "#B91C1C"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#410002"
    background: "#F8F9FF"
    on-background: "#0B1C30"
    surface: "#F8F9FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EFF4FF"
    surface-container: "#E5EEFF"
    surface-container-high: "#DCE9FF"
    surface-container-highest: "#D3E4FE"
    on-surface: "#0B1C30"
    on-surface-variant: "#44474D"
    outline: "#75777E"
    outline-variant: "#C5C6CE"
  dark:
    primary: "#B7C7E5"
    on-primary: "#0B1C32"
    primary-container: "#213149"
    on-primary-container: "#D5E3FF"
    secondary: "#2DD4BF"
    on-secondary: "#00201C"
    secondary-container: "#005047"
    on-secondary-container: "#B5FFF1"
    tertiary: "#EAC166"
    on-tertiary: "#251A00"
    tertiary-container: "#3F2E00"
    on-tertiary-container: "#FFEFD3"
    error: "#FFB4AB"
    on-error: "#410002"
    error-container: "#93000B"
    on-error-container: "#FFDAD6"
    background: "#031427"
    on-background: "#D3E4FE"
    surface: "#031427"
    surface-container-lowest: "#000F21"
    surface-container-low: "#0B1C30"
    surface-container: "#102034"
    surface-container-high: "#1B2B3F"
    surface-container-highest: "#26364A"
    on-surface: "#D3E4FE"
    on-surface-variant: "#C5C6CE"
    outline: "#8E9097"
    outline-variant: "#38485D"
```

## Typography

A three-role editorial pairing balances human readability with quantitative precision:
- **Crimson Pro** (`headline`): Used for page titles, research thesis headlines, and report section headers.
- **PT Sans** (`body` / `label`): Clean humanist sans-serif for conversational prompts, analytical summaries, navigation, and controls.
- **Source Code Pro** (`mono`): Monospace with `tabular-nums` for tickers (`NSE: TCS`), INR figures (`₹3,842.50`), ratios, timestamps, and citation IDs.

```yaml
typography:
  display-lg:
    fontFamily: "Crimson Pro"
    fontSize: 48px
    fontWeight: 600
    lineHeight: 54px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Crimson Pro"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.4px
  headline-lg:
    fontFamily: "Crimson Pro"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Crimson Pro"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "PT Sans"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "PT Sans"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "PT Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "PT Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  label-lg:
    fontFamily: "PT Sans"
    fontSize: 14px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "PT Sans"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "PT Sans"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
```

## Layout & Spacing

The application uses a **12-column Fluid Grid** on desktop with a collapsible `260px` navigation sidebar (`72px` collapsed rail) and a centered reading/composer column (`max-w-[920px]` for conversational research, `max-w-[1160px]` for structured financial reports). On mobile (`< 768px`), the sidebar collapses into a slide-over drawer. All spacing adheres strictly to a `4px` base / `8px` primary rhythm.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on **tonal surface layering** and **1px hairline outlines** (`outline-variant`) rather than heavy drop shadows. Primary interactive surfaces (the central conversational composer and floating drawers) use subtle, low-opacity ambient elevation only; cards and data tables sit flush on `surface-container-lowest` with a crisp `1px` border.

## Shapes

Corners are architectural and restrained: `8px` (`DEFAULT`) for buttons and inputs, `12px` (`md`) for report cards and suggestion tiles, `16px` (`lg`) for the central conversational composer, and `9999px` (`full`) for mode pills, ticker chips, and status badges.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp, immediate, and never decorative. Interactive hover and focus states settle in `120ms`, sidebar collapse/expand and drawer transitions run `220ms` with smooth deceleration, and all animations respect `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of Voice:** Clear, objective, evidence-led, and calm. Never promotional or speculative ("Research use, not investment advice").
- **Capitalisation:** Sentence case for headings, prompts, and buttons; uppercase reserved strictly for ticker symbols (`NSE: TCS`) and compact metadata tags.
- **Numbers & Currency:** Indian Rupees (`₹`) using Indian numbering system (`₹1,42,850 Cr`, `₹3,842.50`) with `tabular-nums` on every financial figure.
- **Empty, Loading, & Error States:** Always distinguish between loading (with elapsed timer and cancel control), partial data (explicitly noting missing filings), empty state (clear next action), and verified evidence snapshots.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
