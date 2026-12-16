---
name: "Medical Tech Workstation"
description: "Modern clinical SaaS design system for a Chinese tertiary hospital centralized medical technology appointment workstation, featuring high information density, calm neutral surfaces, and clear semantic status coding."
---

## Overview

The **Medical Tech Workstation** design system brings Linear-inspired modern SaaS clarity to high-density tertiary hospital clinical workflows. Designed for appointment desk staff, radiologists' coordinators, and HIS administrators on 1440px desktop displays, it replaces heavy legacy table borders and cluttered chrome with crisp pure-white cards resting on a cool `#F6F8FB` clinical canvas.

The aesthetic is **Clinical Minimalist**: calm, precise, and restrained. Visual noise is minimized through subtle 1px hairline dividers, tabular-aligned numerals for order IDs and slot capacities, and purposeful semantic color coding that lets clinicians scan patient requests, slot availability, and booked results in seconds.

## Colors

The palette anchors on medical blue (`#1677FF`) for primary actions and system identity, paired with semantic status hues that carry strict clinical meaning:

- **Medical Blue (`#1677FF`) & Primary (`#0059C7`):** Primary interactive actions, active patient context, and focused navigation states.
- **Teal (`#0D9488`):** Selected states, confirmed bookings, and slot capacity that satisfies batch booking.
- **Amber (`#D97706`):** Pending appointments, rescheduling alerts, insufficient slot capacity, and locked-rule clinical notices.
- **Soft Red (`#DC2626`):** Quick cancellation (`快速退号`) and destructive or blocked states.
- **Clinical Neutrals:** `#F6F8FB` canvas ground with `#FFFFFF` elevated cards and `#191C1E` high-contrast ink.

```yaml
colors:
  medical-blue: "#1677FF"
  medical-blue-tint: "#EDF0FF"
  medical-blue-border: "#AFC6FF"
  medical-blue-text: "#004398"
  teal-booked: "#0D9488"
  teal-booked-tint: "#F2FFFC"
  teal-booked-soft: "#CCFAF1"
  teal-booked-border: "#6BD8CB"
  teal-booked-text: "#005049"
  amber-pending: "#D97706"
  amber-pending-tint: "#FFFBEB"
  amber-pending-soft: "#FEF3C7"
  amber-pending-border: "#FCD34D"
  amber-pending-text: "#6E3900"
  red-cancel: "#DC2626"
  red-cancel-tint: "#FEF2F2"
  red-cancel-border: "#FCA5A5"
  red-cancel-text: "#93000A"
  purple-badge: "#7C3AED"
  purple-badge-tint: "#F5F3FF"
  purple-badge-text: "#5B21B6"
  light:
    primary: "#0059C7"
    on-primary: "#FFFFFF"
    surface: "#FFFFFF"
    on-surface: "#191C1E"
    surface-canvas: "#F6F8FB"
    surface-subtle: "#F1F5F9"
    surface-hover: "#F8FAFC"
    on-surface-muted: "#5B5F61"
    on-surface-subtle: "#6E7073"
    outline: "#E2E8F0"
    outline-subtle: "#EFF1F4"
    outline-strong: "#CBD5E1"
```

## Typography

Typography pairs **Alatsi** for crisp geometric headings, **Instrument Sans** for high-legibility UI controls and clinical metadata, and **Source Code Pro** for monospace order numbers (`SQ20261209001`), service group codes (`MT-SG-CT`), and IDs. All numeric values, dates, times, and slot counts use `tabular-nums` for vertical alignment across dense lists and grids.

```yaml
typography:
  display-lg:
    fontFamily: "Alatsi"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Alatsi"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alatsi"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-sm:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.1px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Built for **1440px** desktop clinical workstations using a full-viewport-height split-pane architecture where each column scrolls independently. A strict **4px / 8px** base spacing grid keeps dense forms, cards, and slot grids aligned without visual crowding.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px
```

## Elevation & Depth

Depth is achieved primarily through **tonal surface separation** (`#FFFFFF` cards on `#F6F8FB` canvas) and **low-contrast 1px hairline borders** (`#E2E8F0`). Shadows are kept ultra-subtle (`0 1px 2px rgba(15, 23, 42, 0.04)`) and reserved for primary cards and sticky action bars, avoiding heavy drop shadows or stacked borders.

## Shapes

Clean, restrained corner radii signal precision: `6px` for compact badges and inputs, `8px` for buttons and slot tiles, `12px` for clinical cards and panels, and `9999px` for status pills and avatar circles.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and immediate so high-frequency clinical data entry never feels sluggish. Interactive hover and selection states resolve within 120ms; panel transitions remain understated.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, clinical, unambiguous, and concise in Simplified Chinese.
- **Terminology:** Use standard Chinese tertiary hospital HIS terms (`申请单`, `号源`, `占位方式`, `执行科室`, `快速退号`, `预约服务组`).
- **Action labels:** Verb-driven (`查询患者`, `确认预约`, `快速退号`, `保存预约控制`).
- **Numbers & dates:** ISO-style dates (`2026-12-16`) and 24-hour time ranges (`08:00-08:30`) with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
