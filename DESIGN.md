# Design: Audit Workpaper

The page is an auditor's working sheet. The pad is pale green with column rules. Figures are in graphite, red pencil marks only the live exceptions, and a green tick means checked. Decisions are written onto the rows themselves, with no badges or chips.

## Colour

Restrained: tinted neutrals from the pad and one signal colour. Red is used only for exceptions, holds and the at-risk total.

| Token | Value | Use |
|---|---|---|
| `--paper` | `#EEF3E6` | page ground, note rows |
| `--paper-deep` | `#E2EAD8` | row hover |
| `--rule` | `#BFD2B4` | row rules, body column rules |
| `--rule-strong` | `#8FB08A` | section rules, input underlines |
| `--band` | `#2F5D46` | table header band, primary button, focus ring |
| `--band-ink` | `#F3F7EE` | text on the band |
| `--ink` | `#1C2421` | figures and body text |
| `--ink-soft` | `#46574D` | labels and secondary text (AA on paper) |
| `--red` | `#B3261E` | exception circles, hold, at-risk total |
| `--red-wash` | `#F6DEDA` | differing cells, error box, selection |
| `--tick` | `#2C7A4B` | checked tick, approval initials |

The scene is a bookkeeper at a desk in office daylight, so the page is light.

## Type

- **Archivo** (variable, self-hosted in `assets/fonts/`): everything typed. Headings are 800 weight at `font-stretch: 87.5%`, with -0.03em tracking. All figures use `tabular-nums`.
- **Reenie Beanie** (self-hosted): pencil writing only. That covers note letters, initials, the margin status line, "missing" and the reviewer-note input. Never use it for information that has no typed equivalent.
- Labels are 11-12px uppercase with +0.06-0.08em tracking. There are no eyebrows above headings.

## Components

- **Title block:** a bordered strip of fields (Workpaper, Period, Prepared by, Data, Reviewed by). The initials input feeds the approval marks.
- **Totals:** a footed column with ruled rows. The at-risk figure is red with a double underline. Not stat cards.
- **Legend:** four drawn marks (tick, red loop, initials, red strike) explaining the ledger.
- **Ledger:** a real `<table>` with a green header band and 46px rows. On an exception, a hand-drawn red loop goes around the failing figure. The mark column shows the tick, the note letter or the decision.
- **Note row:** sits under each exception. It holds the note letter, a STOP or CHECK severity box, the messages, a "Tie out against row N" disclosure (comparison table with differing cells in red wash), the reviewer note, and Approve payment / Hold.
- **Buttons:** 3px radius with a 1.5px border. Primary is the band green. Hold is red outline and fills red when pressed. Approve fills green when pressed. Hover lifts 1px, press drops 1px.
- **Filters:** text buttons with a red underline for the active one.

## Motion

There is one moment: red pencil loops draw around the exceptions on load, staggered, using an exponential ease-out of 0.7s. Approving draws the tick. Everything is static under `prefers-reduced-motion`.

## Responsive

Below 760px, ledger rows become three-column entries in this order: number, date, mark / line items / subtotal, tax, total. Labels come from `data-label`. The title block becomes two columns below 900px. Tested at 390px and 1440px.
