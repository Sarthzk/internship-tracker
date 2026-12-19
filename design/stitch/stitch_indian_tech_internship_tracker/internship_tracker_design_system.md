---
name: "Internship Tracker Design System"
description: "A calm, trustworthy, high-signal design system for Indian engineering students scanning official tech internship openings on mobile and desktop."
---

## Overview

Internship Tracker is built for Indian CS and engineering students (2027–2029 batches) who arrive mostly from Telegram links on a 390px phone screen and want to verify and apply to real internships fast. The visual language is **Pure Minimal Editorial**: generous warm-paper whitespace (`#FAFAF8`), sophisticated restraint with zero heavy card boxes or borders, high-end **Newsreader** serif headings paired with **Instrument Sans** UI copy, and a single subtle earthy terracotta accent (`#8C4A32`) reserved strictly for critical interactive actions.

Every design decision prioritizes calm clarity and trust: open typographic rows separated by whisper-thin hairlines, tabular numerals for timestamps and counts, and strict progressive disclosure so unknown fields never leave awkward clutter.

## Colors

The palette rests on warm gallery paper (`#FAFAF8`) and deep charcoal ink (`#181816`) in light mode, with warm charcoal (`#141412`) and off-white ink (`#F2F0EB`) in dark mode. A single subtle earthy terracotta (`#8C4A32` light / `#C87D62` dark) is used exclusively for critical interactive accents.

- **Primary:** Subtle earthy terracotta (`#8C4A32`) for primary action buttons ("Apply on official site", "Join the waitlist"), active filter states, and critical links.
- **Inverse Primary:** Warm clay (`#D69F8A`) for text links on dark surfaces.
- **Secondary Container:** Soft clay wash (`#F2E7E2` light / `#2D211C` dark) for subtle "NEW" (<24h) indicators.
- **Outline & Surface Tiers:** Heavy borders and card backgrounds are removed; whisper-thin `1px` `outline-variant` hairlines (`#E5E3DC`) separate editorial rows across generous whitespace.

```yaml
colors:
  light:
    primary: "#8C4A32"
    on-primary: "#FFFFFF"
    primary-container: "#733B26"
    on-primary-container: "#F9EBE6"
    secondary: "#63615B"
    on-secondary: "#FFFFFF"
    secondary-container: "#F2E7E2"
    on-secondary-container: "#6B3623"
    tertiary: "#5E5A52"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#ECEAE4"
    on-tertiary-container: "#181816"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FAFAF8"
    on-background: "#181816"
    surface: "#FAFAF8"
    surface-dim: "#E8E6E0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FAFAF8"
    surface-container-low: "#F4F3EF"
    surface-container: "#ECEAE4"
    surface-container-high: "#E2DFD7"
    surface-container-highest: "#D8D4CA"
    on-surface: "#181816"
    surface-variant: "#ECEAE4"
    on-surface-variant: "#63615B"
    outline: "#8A877F"
    outline-variant: "#E5E3DC"
    inverse-surface: "#181816"
    inverse-on-surface: "#FAFAF8"
    inverse-primary: "#D69F8A"
  dark:
    primary: "#C87D62"
    on-primary: "#1C110D"
    primary-container: "#8C4A32"
    on-primary-container: "#F9EBE6"
    secondary: "#A8A59E"
    on-secondary: "#141412"
    secondary-container: "#2D211C"
    on-secondary-container: "#E8CFC6"
    tertiary: "#A8A59E"
    on-tertiary: "#141412"
    tertiary-container: "#252420"
    on-tertiary-container: "#F2F0EB"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#141412"
    on-background: "#F2F0EB"
    surface: "#141412"
    surface-dim: "#0E0E0C"
    surface-bright: "#2E2D28"
    surface-container-lowest: "#141412"
    surface-container-low: "#1C1B18"
    surface-container: "#252420"
    surface-container-high: "#2E2D28"
    surface-container-highest: "#3A3832"
    on-surface: "#F2F0EB"
    surface-variant: "#2E2D28"
    on-surface-variant: "#A8A59E"
    outline: "#78756E"
    outline-variant: "#2E2D28"
    inverse-surface: "#F2F0EB"
    inverse-on-surface: "#141412"
    inverse-primary: "#C87D62"
```

## Typography

A refined editorial pairing: **Newsreader** for display and section/role headings, **Instrument Sans** for clean UI copy and metadata, and **Spline Sans Mono** for timestamps and counts. All numeric counts and relative times use `tabular-nums`.

```yaml
typography:
  display-md:
    fontFamily: "Newsreader"
    fontSize: 36px
    fontWeight: 500
    lineHeight: 42px
    letterSpacing: -0.5px
  display-md-mobile:
    fontFamily: "Newsreader"
    fontSize: 30px
    fontWeight: 500
    lineHeight: 36px
    letterSpacing: -0.3px
  headline-lg:
    fontFamily: "Newsreader"
    fontSize: 26px
    fontWeight: 500
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Newsreader"
    fontSize: 22px
    fontWeight: 500
    lineHeight: 28px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Newsreader"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
```

## Layout & Spacing

Mobile-first single-column utility layout (`390px` viewport with `16px` horizontal page padding) that scales cleanly to a centered `1040px` max-width container on desktop (`1280px` viewport) with a two-column listing grid and persistent filter bar. A strict `4px` base grid keeps compact card internals (`12px`–`16px` padding) distinct from section gaps (`24px`–`32px`).

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Flat tonal layering with `1px` `outline-variant` hairline borders. Cards sit on `surface-container-lowest` against a `surface` page canvas without drop shadows. Interactive hover states shift surface tone subtly to `surface-container-low` or deepen the border to `outline`. Modal bottom sheets use a `scrim` backdrop (`40%` opacity) and crisp top border radius without backdrop blur.

## Shapes

Crisp, utilitarian `8px` corners on listing cards, search inputs, and primary buttons; `6px` on compact metadata tags; and full pill (`9999px`) on filter chips and status badges.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Fast, understated feedback with zero decorative animation. State transitions (filter chip toggles, hover states, sort changes) complete in `120ms` using `ease-out`. Bottom sheets enter in `220ms` with deceleration and exit in `150ms`. Skeleton loading cards use a calm, low-contrast opacity pulse.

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

- **Tone of voice:** Trustworthy, calm, matter-of-fact. Never use fake urgency ("Apply before it's gone!", "Hot!") or startup buzzwords.
- **Capitalisation:** Sentence case for headings, buttons, tags, and filter labels ("Apply on official site", "Recently closed", "No internships match these filters").
- **Terminology:** Always say "official careers site" or "official site", "openings" or "internships", and "batch" (e.g., "2027 batch").
- **Unknown fields:** Never display "N/A", "Unknown", or "Not specified" on listing cards — omit the tag completely when data is missing.
- **Numbers & timestamps:** Relative times are compact ("3h ago", "12 min ago", "2d ago") with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Bottom Sheet** → `@components/bottom-sheet.html` — `bottom-sheet-default`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Empty State** → `@components/empty-state.html` — `empty-state-default`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
- **Skeleton** → `@components/skeleton.html` — `skeleton-text`, `skeleton-card`
