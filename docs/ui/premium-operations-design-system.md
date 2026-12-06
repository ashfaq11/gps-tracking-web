# GPS Tracking — Premium Operations UI System

## Intent

A calm, high-clarity fleet operations interface. The map and live vehicle state remain the primary visual content; navigation, filters, tables, and controls provide a quiet frame. The visual identity uses a midnight/porcelain neutral foundation with a selectable, high-contrast accent.

This system applies the practical audit and consistency principles of UI UX Pro Max and Bencium Controlled UX Designer, with the subject-led visual distinctiveness principles of Bencium Innovative UX Designer. It is an implementation system for the approved **premium operations** direction, not a claim that automated tools visually approved the result.

## Audit findings addressed

- The original stylesheet accumulated several generations of overlapping visual overrides, including legacy blue/green foundations and a separate forest/ivory theme.
- Dashboard and sign-in hero panels retained hard-coded blue gradients while the rest of the app used selectable accents.
- Selected-vehicle states contained hard-coded violet values that did not follow the selected accent.
- Typography and control dimensions varied between global primitives, navigation, feature pages, and mobile states.
- Some page-specific CSS used literal status and highlight colors instead of semantic tokens.
- Shared cards, tables, form controls, navigation, and dialogs needed a more coherent radius, border, shadow, spacing, and type hierarchy.

## Color foundation

### Neutral surfaces

| Token | Light | Dark | Role |
|---|---|---|---|
| `--bg` | `#f3f6fa` | `#0a111d` | App canvas |
| `--bg-raised` | `#ffffff` | `#111c2b` | Cards and panels |
| `--bg-raised-2` | `#f7f9fc` | `#172538` | Secondary surfaces |
| `--bg-input` | `#ffffff` | `#0e1927` | Inputs |
| `--border` | `#e1e7ef` | `#26364a` | Standard separators |
| `--border-strong` | `#c7d1df` | `#3a4d65` | Control outlines |
| `--text` | `#172334` | `#edf3fa` | Primary text |
| `--text-muted` | `#526176` | `#a8b6c8` | Supporting text |
| `--text-faint` | `#5f6f84` | `#7c8da3` | Tertiary text |

### Selectable accent palettes

Existing persisted keys are retained so saved preferences remain compatible. Their display names and colors are refreshed.

| Existing key | Display name | Light accent | Dark accent |
|---|---|---|---|
| forest | Lagoon teal | `#0f766e` | `#5eead4` |
| ocean | Cobalt blue | `#315fc8` | `#91b4ff` |
| violet | Amethyst | `#7656c9` | `#c4adff` |
| rose | Coral | `#c64b70` | `#ff9db7` |
| amber | Saffron | `#94610d` | `#f5c46b` |
| teal | Jade | `#16806f` | `#72dfc9` |
| slate | Graphite | `#526174` | `#b3c1d4` |
| indigo | Iris | `#5058b8` | `#a9adff` |

Accent selection must not recolor semantic state. Live, idle, stale, offline, and danger retain dedicated semantic tokens and labels/icons so state is never conveyed by color alone.

| Semantic token | Light | Dark |
|---|---|---|
| `--live` | `#147d58` | `#55d6a5` |
| `--idle` | `#94620c` | `#f3c46b` |
| `--stale` | `#b85b2b` | `#f39a6b` |
| `--offline` | `#64748b` | `#91a0b4` |
| `--danger` | `#bd4050` | `#ff8795` |

## Typography

- UI family: Inter when available, then native system UI fallbacks.
- Body: 14px, 1.55 line-height.
- Page title: responsive 24–30px, semibold, tight tracking.
- Section heading: 18px; card heading: 15px.
- Body supporting copy: 13–14px.
- Table and dense metadata: 13px; labels: 11–12px with restrained uppercase tracking.
- Numeric readings use tabular figures; identifiers and coordinates use the monospace stack.
- Preserve sentence case for navigation, field labels, and user-facing actions. Uppercase is reserved for compact table headers and section overlines.

## Spacing and geometry

Angular Material system color tokens are mapped to the same surface, accent, border, and danger variables so Material controls do not introduce a second visual palette.

Use the 4px base rhythm: 4, 8, 12, 16, 20, 24, 32, 40, 48px. Avoid arbitrary one-off spacing where a token fits.

- Standard card radius: 16px; compact control radius: 10px.
- Standard button/input height: 42px; compact control height: 36px.
- Desktop navigation width: 256px; collapsed navigation remains 64px.
- Desktop header height: 60px; mobile header: 56px.
- Main content max width: 1720px.
- Card headings: 14–16px padding; card body: 18px desktop / 14px mobile.
- Table cells: 12–14px horizontal padding; dense metadata remains compact.
- Touch targets should remain at least 44px for primary mobile navigation and frequently used controls.

## Component rules

- **Cards:** raised surface, subtle border, restrained shadow; avoid heavy shadows and decorative gradients.
- **Primary action:** one dominant action per workflow region; use the selected accent with a contrast-appropriate foreground.
- **Secondary action:** neutral surface and border. Tertiary action: quiet/ghost.
- **Inputs:** consistent height, padding, border, focus ring, and placeholder contrast.
- **Tables:** tabular numbers, aligned numeric columns, stable header hierarchy, clear row hover, and responsive card treatment where already supported.
- **Status:** semantic color plus text and/or icon; never rely on hue alone.
- **Map overlays:** keep the map visually dominant; use translucent raised panels and clear 44px map controls.
- **Dialogs/drawers:** consistent 18px radius, strong surface separation, and preserved focus behavior.
- **Motion:** short state transitions; honor reduced-motion preferences. Do not animate layout dimensions or use motion that competes with live map movement.

## Responsive behavior

- Wide desktop: persistent sidebar and spacious operational content.
- Tablet/mobile: navigation becomes the existing drawer; preserve current routes and bottom navigation behavior.
- Mobile: stack dashboard panels, wrap action groups, retain readable map controls, and prevent tables/forms from forcing viewport overflow.
- Validate at 360px, 390px, 768px, 1024px, and 1440px widths. These are QA checkpoints, not rigid layout breakpoints.

## Accessibility and verification boundaries

Use WCAG 2.2 AA as the target: 4.5:1 for normal text, 3:1 for large text and meaningful UI boundaries; visible keyboard focus; semantic controls; reduced motion; adequate touch targets; and non-color status cues. Accent/foreground pairs were checked with the WCAG contrast formula: the eight light-theme accent pairs range from 4.52:1 to 6.32:1, and dark-theme pairs from 8.32:1 to 12.05:1. Full-page contrast, keyboard flows, zoom/reflow, real-device touch behavior, and map overlays still require runtime verification. No accessibility certification is claimed by token definition alone.

## Scope and compatibility

This update is intended to be visual-only. It does not intentionally alter routes, APIs, permissions, data models, tracking behavior, map interactions, reports, or business workflows. Existing theme preference keys and accent storage keys are retained. Build, automated tests, browser rendering, and device-level visual verification must pass before merge.
