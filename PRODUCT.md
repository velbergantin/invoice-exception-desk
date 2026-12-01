# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML, CSS and plain JavaScript. No build step and no dependencies. It must work when opened from a local file and on GitHub Pages.

## Users

The primary audience is Upwork buyers: bookkeepers, accounts-payable clerks and small-business finance leads deciding whether to hire the freelancer who built this. They open the link from a proposal or portfolio and spend a minute or two judging it.

The secondary audience is the reviewer the tool is built for: a person clearing a batch of supplier bills before a payment run.

## Product Purpose

The tool catches duplicate bills and wrong invoice totals before they are paid. Rules find the problem, and a person approves or holds each flagged invoice. The decisions export as a CSV report.

Success: a buyer sees in the first screen what it catches and that it really works, tries it on the sample data, and contacts the freelancer for a pilot.

## Positioning

It does not just claim "AI finds errors". It proves the check on the page: matched invoices sit side by side with the exact cents that differ. A person decides every payment, nothing is auto-paid or auto-deleted, and money is handled as integer cents.

## Operating Context

- Sample data is 12 fictional invoices in USD. Five are flagged and USD 254.40 is at risk.
- The user can load their own CSV, which is read in the browser and never uploaded.
- The intended pilot is read-only: one month of bills from the client's accounting export, Google Sheet or inbox.

## Capabilities and Constraints

- The rules live in `rules.js`: parseCSV, analyze, formatCents, toReportCSV and SAMPLE_CSV. Their behavior and tests must not change.
- The six checks: DUPLICATE, NUMBER_REUSED, LIKELY_DUPLICATE, TOTAL_MISMATCH, LINES_MISMATCH and MISSING_FIELD.
- Decisions are kept in memory only. Exports guard against spreadsheet formula injection. Uploads are capped at 1 MB.
- Not built: live connections to QuickBooks, Xero or Gmail, AI extraction, and saved history.

## Brand Commitments

The page is labeled as a demo with fictional data. Built by velbergantin.

## Evidence on Hand

There are no clients, testimonials, metrics or logos. Never invent any. The only proof is the working tool and its sample data.

## Product Principles

1. Prove it, don't claim it. The working check is the pitch.
2. A person decides every payment.
3. Be honest about scope: fictional data, demo, and the parts that aren't connected yet.
4. Exact money handling. A cent of difference is visible and explained.

## Accessibility & Inclusion

WCAG AA contrast. Full keyboard use. Every target is at least 44px. Colour is never the only signal. Respect reduced motion. Works at 390px width.
