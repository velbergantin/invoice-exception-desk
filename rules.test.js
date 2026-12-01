const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseCSV, analyze, formatCents, toReportCSV, SAMPLE_CSV } = require('./rules.js');

const header = SAMPLE_CSV.split('\n')[0];

test('loads as a classic script and formats integer cents', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('./rules.js'), 'utf8'), context);
  assert.equal(context.InvoiceRules.SAMPLE_CSV, SAMPLE_CSV);
  assert.equal(formatCents(123450), '1,234.50');
  assert.equal(formatCents(-5), '-0.05');
  assert.equal(formatCents(0), '0.00');
});

test('parses reordered headers, BOM, CRLF, quotes, multiline fields, and blank records', () => {
  const csv = '\uFEFFTOTAL,VENDOR,INVOICE_NUMBER,INVOICE_DATE,CURRENCY,LINE_ITEMS,TAX,SUBTOTAL\r\n\r\n' +
    '"1,234.50","Finch, ""North""\r\nOffice",F-1,2026-01-01,USD,"1,200.00; -0.50",35,1199.50\r\n';
  assert.deepEqual(parseCSV(csv), {
    invoices: [{ row: 3, vendor: 'Finch, "North"\r\nOffice', invoiceNumber: 'F-1',
      invoiceDate: '2026-01-01', currency: 'USD', lineItems: [120000, -50],
      subtotal: 119950, tax: 3500, total: 123450 }],
    errors: [],
  });
});

test('reports invalid rows and missing headers', () => {
  const csv = [header, 'A,1,d,USD,,1,,1', 'A,2,d,USD,,1,0,1.001',
    'A,3,d,USD,,1,0', 'A,4,d,USD,1;,1,0,1', 'A"bad,5,d,USD,,1,0,1',
    'A,6,d,USD,,1,0,1', 'A,7,d,USD,,1,0,"1'].join('\n');
  const { invoices, errors } = parseCSV(csv);
  assert.deepEqual(invoices.map(invoice => invoice.row), [7]);
  assert.deepEqual(errors.map(error => error.row), [2, 3, 4, 5, 6, 8]);
  const missing = parseCSV('vendor,total\nA,1');
  assert.deepEqual(missing.invoices, []);
  assert.equal(missing.errors.length, 1);
  assert.equal(missing.errors[0].row, 1);
});

test('sample has the exact expected summary and issue codes', () => {
  const { invoices, errors } = parseCSV(SAMPLE_CSV);
  assert.deepEqual(errors, []);
  const { results, summary } = analyze(invoices);
  assert.deepEqual(summary, {
    total: 12, flagged: 5, clean: 7, duplicates: 3, mathErrors: 2, atRisk: { USD: 25440 },
  });
  assert.deepEqual(results.filter(result => result.issues.length).map(({ invoice, issues }) =>
    [invoice.row, ...issues.map(({ code, severity, relatedRows }) => [code, severity, relatedRows])]), [
    [3, ['DUPLICATE', 'high', [2]]],
    [5, ['LIKELY_DUPLICATE', 'medium', [4]]],
    [7, ['NUMBER_REUSED', 'high', [6]]],
    [8, ['LINES_MISMATCH', 'medium', []]],
    [9, ['TOTAL_MISMATCH', 'high', []]],
  ]);
  assert.deepEqual(results.map(result => result.invoice), invoices);
});

test('omits missing fields from matching and counts overlapping risk once', () => {
  const { invoices } = parseCSV([header, 'A,1,d,USD,1,1,0,2', 'A,1,d,USD,2,1,0,2',
    'A,,d,USD,,2,0,2', 'A,,d,USD,,2,0,2', 'A,1,d,EUR,,2,0,2'].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(result => result.issues.map(issue => issue.code)), [
    ['TOTAL_MISMATCH'], ['DUPLICATE', 'LINES_MISMATCH', 'TOTAL_MISMATCH'],
    ['MISSING_FIELD'], ['MISSING_FIELD'], ['NUMBER_REUSED'],
  ]);
  assert.deepEqual(summary, {
    total: 5, flagged: 5, clean: 0, duplicates: 2, mathErrors: 2, atRisk: { USD: 300 },
  });
});

test('reports flagged rows only and escapes formulas, quotes, commas, and newlines', () => {
  const invoice = { row: 2, vendor: '=1+1', invoiceNumber: '+123', currency: '@USD', total: -123450 };
  const issues = [{ code: 'TOTAL_MISMATCH' }];
  const results = [{ invoice, issues }, { invoice: { ...invoice, row: 3 }, issues },
    { invoice: { ...invoice, row: 4 }, issues: [] }];
  const reportHeader = 'row,vendor,invoice_number,currency,total,issues,decision,note';
  for (const prefix of ['=', '+', '-', '@', '\t', '\r']) {
    const note = prefix + 'a,"b"\nnext';
    const report = toReportCSV(results, { 2: { status: 'approved', note } });
    assert.equal(report, reportHeader +
      '\r\n2,\'=1+1,\'+123,\'@USD,"\'-1,234.50",TOTAL_MISMATCH,approved,"\'' +
      note.replace(/"/g, '""') + '"\r\n3,\'=1+1,\'+123,\'@USD,"\'-1,234.50",TOTAL_MISMATCH,pending,');
  }
  assert.equal(toReportCSV([]), reportHeader);
});
