# Invoice Exception Desk

**Live demo:** https://velbergantin.github.io/invoice-exception-desk/

Catch duplicate bills and wrong totals before they are paid. Rules find the problem. A person approves or holds each flagged invoice, then exports the decisions as a CSV report.

> Demo with fictional data. It runs in your browser and does not upload files. It is not connected to any accounting system.

![Invoice Exception Desk screenshot](screenshot.png)

## What it checks

| Check | Severity | Example in the sample data |
|---|---|---|
| Same vendor, invoice number and amount (ignores case, spaces and punctuation) | High | `JO-104` and `jo 104` from the same vendor |
| Invoice number reused with a different amount or currency | High | `BL-52` billed twice with different totals |
| Same vendor, date and amount, but a different invoice number | Check | `HF-212` and `HF-213` |
| Subtotal plus tax does not equal the total | High | 300.00 + 24.00 billed as 330.00 |
| Line items do not add up to the subtotal | Check | 115.00 + 50.00 against a 175.00 subtotal |
| Missing vendor, number, date or currency | Check | Empty values never count as a match |
| Near-duplicate invoice number: leading zeros (`INV-1023` / `INV-01023`) or two swapped digits, same vendor, currency and total | Check | Sequential numbers such as `INV-1001`, `INV-1002` are not flagged |
| Credit note (negative total) | Note | Never a duplicate of the original bill; reviewer marks it "credit checked", not "approved" |

Vendor names ignore case, punctuation and legal suffixes, so `Acme LLC`, `Acme L.L.C.` and `ACME, Inc.` are the same vendor.

Amounts are handled as integer cents, so rounding never creates or hides a mismatch. Rows that cannot be read (a bad amount or the wrong number of columns) are listed as errors. They are never set to zero.

## Try it

1. Open the live demo. It loads 12 fictional invoices: 5 are flagged, and USD 254.40 is at risk.
2. Type your initials in **Reviewed by**. Each exception is circled in red where it fails. Open **Tie out against row N** to see the matching invoices side by side.
3. Click **Approve payment** or **Hold**, and add a note. Approvals carry your initials.
4. Click **Export reviewed sheet (CSV)** to download the flagged bills with your decisions.
5. To check your own file, click **Download sample CSV**, replace the rows, then use **Check your own CSV**.

CSV columns: `vendor,invoice_number,invoice_date,currency,line_items,subtotal,tax,total`. Separate line item amounts with `;`.

The exported report guards against spreadsheet formula injection. A cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe.

## Run locally

Open `index.html` in a browser. There is no build step and nothing to install.

Tests need Node 18 or later:

```bash
node --test
```

## Files

- `rules.js` - the CSV parser, the checks and the report export. It works in the browser and in Node.
- `rules.test.js` - tests for every check, CSV edge cases and report escaping.
- `index.html` - the review sheet. The design system is in `DESIGN.md` and the product brief is in `PRODUCT.md`.

## For a real business

A free bill audit starts read-only. It reads one month of bills from the client's accounting export, Google Sheet or inbox, then shows the exceptions found and the review time saved. Nothing is paid, edited or deleted without a person's approval. The same checks can then run on a schedule in n8n and send flagged bills to the reviewer.

Built by [velbergantin](https://github.com/velbergantin).
