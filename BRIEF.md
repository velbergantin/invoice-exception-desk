# Back-end brief: invoice exception rules

Goal: pure rules engine for a static, offline browser demo that flags duplicate bills and incorrect invoice totals. Write `rules.js` and `rules.test.js` in this folder. Nothing else (the UI is written separately). No dependencies, no build step, no network. Do not read `.env` or credential files. Do not read outside this folder. Do not commit.

`rules.js` must load as a classic `<script>` from file:// (sets `globalThis.InvoiceRules`) and via `require` in Node (`module.exports`). Take the smallest code that is correct.

## API
- `parseCSV(text)` -> `{ invoices, errors }`. Header: `vendor,invoice_number,invoice_date,currency,line_items,subtotal,tax,total`. `line_items` is amounts separated by `;` and may be empty. Header order-insensitive and case-insensitive. Handle quoted fields (commas, doubled quotes, newlines), CRLF, BOM, blank lines. `errors` is `[{row, message}]`; a bad row (invalid or missing money value, wrong column count) is reported and excluded, never silently turned into 0. Missing required header: one error with row 1, no invoices. `row` is the 1-based CSV record number (header = 1).
- Invoice: `{ row, vendor, invoiceNumber, invoiceDate, currency, lineItems: [cents], subtotal, tax, total }`. All money is integer cents; never do float comparisons. Accept `1,234.50` when quoted. Reject more than 2 decimals.
- `analyze(invoices)` -> `{ results: [{ invoice, issues: [{ code, severity: 'high'|'medium', message, relatedRows }] }], summary: { total, flagged, clean, duplicates, mathErrors, atRisk: { [currency]: cents } } }`. One result per invoice, input order.
  - `DUPLICATE` (high): same vendor (ignore case, punctuation, extra spaces) and same invoice number (ignore case, spaces, punctuation) and same currency and total. Flag later copies only; the first occurrence stays clean.
  - `NUMBER_REUSED` (high): same vendor and number, different total or currency. Flag later ones.
  - `LIKELY_DUPLICATE` (medium): same vendor, currency, total and date, different number. Flag later ones.
  - `LINES_MISMATCH` (medium): line items present and their sum differs from subtotal.
  - `TOTAL_MISMATCH` (high): subtotal + tax differs from total.
  - `MISSING_FIELD` (medium): vendor, invoice number, date or currency empty. Empty values must not make rows match as duplicates.
  - Messages are plain English for a bookkeeper and include the amounts or row numbers.
  - `duplicates` counts invoices with DUPLICATE, NUMBER_REUSED or LIKELY_DUPLICATE. `mathErrors` counts invoices with LINES_MISMATCH or TOTAL_MISMATCH. `atRisk` counts each invoice once: full total if DUPLICATE or LIKELY_DUPLICATE, otherwise the absolute TOTAL_MISMATCH difference. Omit zero currencies.
- `formatCents(cents)` -> `"1,234.50"`.
- `toReportCSV(results, decisions)` -> CSV of flagged invoices only: row, vendor, invoice_number, currency, total, issues, decision, note. `decisions` is `{ [row]: { status: 'approved'|'rejected', note } }`; default decision `pending`. Escape correctly and neutralise spreadsheet formula injection (cells starting with = + - @ tab or CR).
- `SAMPLE_CSV`: 12 invoices from fictional vendors, one currency (USD), realistic amounts: at least one DUPLICATE (with differently formatted number), one LIKELY_DUPLICATE, one NUMBER_REUSED, one LINES_MISMATCH, one TOTAL_MISMATCH, and 6 or more clean rows.

## Verify
`node --test` passes. Cover every issue code, CSV edge cases, injection escaping, and the exact summary for SAMPLE_CSV.
