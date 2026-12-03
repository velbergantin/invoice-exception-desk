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

test('credit notes parse as signed cents and are distinct from the original invoices', () => {
  const { invoices, errors } = parseCSV([header,
    'A,INV-1,d,USD,50,50,5,55',
    'A,INV-2,d,USD,100,100,10,110',
    'A,INV-1,d,USD,-50,-50,-5,-55',
    'A,CN-2,d,USD,-100,-100,-10,-110',
    'A,INV-1,e,USD,-30,-30,-3,-33',
  ].join('\n'));
  assert.deepEqual(errors, []);
  const { lineItems, subtotal, tax, total } = invoices[2];
  assert.deepEqual({ lineItems, subtotal, tax, total }, {
    lineItems: [-5000], subtotal: -5000, tax: -500, total: -5500,
  });

  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) => issues.map(issue => issue.code)), [
    [], [], ['CREDIT_NOTE'], ['CREDIT_NOTE'], ['CREDIT_NOTE'],
  ]);
  assert.deepEqual(results[2].issues[0], {
    code: 'CREDIT_NOTE',
    severity: 'low',
    message: 'Credit note for -55.00 USD. Check it is linked to an original invoice.',
    relatedRows: [],
  });
  assert.equal(summary.duplicates, 0);
  assert.deepEqual(summary.atRisk, {});
});

test('identical credit notes are duplicates and credit notes never add exposure', () => {
  const { invoices } = parseCSV([header,
    'A,CN-1,d,USD,-50,-50,-5,-55',
    'A,CN-1,e,USD,-50,-50,-5,-55',
    'A,CN-9,f,USD,-80,-80,-8,-89',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results[1].issues.map(({ code, severity, relatedRows }) => [code, severity, relatedRows]), [
    ['CREDIT_NOTE', 'low', []], ['DUPLICATE', 'high', [2]],
  ]);
  assert.deepEqual(results[2].issues.map(issue => issue.code), ['CREDIT_NOTE', 'TOTAL_MISMATCH']);
  assert.equal(summary.duplicates, 1);
  assert.deepEqual(summary.atRisk, {});
});

test('opposite signs flag the full total difference without treating the row as a credit note', () => {
  const { invoices } = parseCSV([header,
    'A,INV-1,d,USD,100,100,10,-110',
    'A,INV-2,d,EUR,-100,-100,-10,110',
    'A,INV-2,e,EUR,-100,-100,-10,110',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) => issues.map(issue => issue.code)), [
    ['TOTAL_MISMATCH'], ['TOTAL_MISMATCH'], ['DUPLICATE', 'TOTAL_MISMATCH'],
  ]);
  assert.deepEqual(summary.atRisk, { USD: 22000, EUR: 44000 });
  assert.equal(formatCents(summary.atRisk.USD), '220.00');
});

test('leading zeros trigger a near duplicate and exact matching takes precedence per pair', () => {
  const { invoices } = parseCSV([header,
    'A,INV-001,d,USD,55,55,0,55',
    'A,INV-0001,e,USD,55,55,0,55',
    'A,inv 001,f,USD,55,55,0,55',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) =>
    issues.map(({ code, severity, relatedRows }) => [code, severity, relatedRows])), [
    [],
    [['NEAR_DUPLICATE_NUMBER', 'medium', [2]]],
    [['DUPLICATE', 'high', [2]], ['NEAR_DUPLICATE_NUMBER', 'medium', [3]]],
  ]);
  assert.equal(summary.duplicates, 2);
  assert.deepEqual(summary.atRisk, { USD: 11000 });
});

test('adjacent transpositions trigger a near duplicate across dates', () => {
  const { invoices } = parseCSV([header,
    'A,INV-1023,d,USD,55,55,0,55',
    'A,INV-1032,e,USD,55,55,0,55',
    'A,INV-1032,d,USD,55,55,0,55',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) =>
    issues.map(({ code, relatedRows }) => [code, relatedRows])), [
    [],
    [['NEAR_DUPLICATE_NUMBER', [2]]],
    [['DUPLICATE', [3]], ['LIKELY_DUPLICATE', [2]]],
  ]);
  assert.equal(summary.duplicates, 2);
});

test('single-character substitutions, insertions, and deletions do not trigger near duplicates', () => {
  for (const number of ['INV-9623', 'INV-0523', 'INV-95234', 'INV-923']) {
    const { invoices } = parseCSV([header,
      'A,INV-9523,d,USD,55,55,0,55',
      'A,' + number + ',e,USD,55,55,0,55',
    ].join('\n'));
    const { results } = analyze(invoices);
    assert.deepEqual(results[1].issues, [], number);
  }
});

test('fixed-price sequential invoice numbers stay clean', () => {
  const { invoices } = parseCSV([header,
    'A,INV-1001,d,USD,55,55,0,55',
    'A,INV-1002,e,USD,55,55,0,55',
    'A,INV-1003,f,USD,55,55,0,55',
    'A,INV-1004,g,USD,55,55,0,55',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.ok(results.every(({ issues }) => issues.length === 0));
  assert.equal(summary.clean, 4);
});

test('similar numbers with different vendors, currencies, or totals do not match', () => {
  for (const number of ['INV-01023', 'INV-1032']) {
    const variants = [
      `B,${number},e,USD,55,55,0,55`,
      `A,${number},f,EUR,55,55,0,55`,
      `A,${number},g,USD,60,60,0,60`,
    ];
    for (const variant of variants) {
      const { invoices } = parseCSV([header, 'A,INV-1023,d,USD,55,55,0,55', variant].join('\n'));
      const { results, summary } = analyze(invoices);
      assert.deepEqual(results[1].issues, [], variant);
      assert.equal(summary.duplicates, 0);
    }
  }
});

test('vendor grouping ignores trailing legal suffixes', () => {
  const { invoices } = parseCSV([header,
    'Acme Supplies LLC,A-1,d,USD,55,55,0,55',
    '"ACME Supplies, Inc.",A-1,e,USD,55,55,0,55',
    'Acme Supplies GmbH,A-01,f,USD,55,55,0,55',
    'Acme Suppliesllc,A-1,g,USD,55,55,0,55',
  ].join('\n'));
  const { results, summary } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) =>
    issues.map(({ code, relatedRows }) => [code, relatedRows])), [
    [],
    [['DUPLICATE', [2]]],
    [['NEAR_DUPLICATE_NUMBER', [2, 3]]],
    [],
  ]);
  assert.equal(summary.duplicates, 2);
});

test('punctuated and plain legal suffixes group under the same vendor name', () => {
  const { invoices } = parseCSV([header,
    'Acme LLC,A-1,d,USD,55,55,0,55',
    'Acme L.L.C.,A-1,e,USD,55,55,0,55',
    '"Acme, Inc.",A-1,f,USD,55,55,0,55',
    'ACME Inc,A-1,g,USD,55,55,0,55',
    'Acme-Ltd Co.,A-1,h,USD,55,55,0,55',
    'Acme Corp Company.,A-1,i,USD,55,55,0,55',
  ].join('\n'));
  const { results } = analyze(invoices);
  assert.deepEqual(results.map(({ issues }) => issues.map(({ code, relatedRows }) => [code, relatedRows])), [
    [],
    [['DUPLICATE', [2]]],
    [['DUPLICATE', [2, 3]]],
    [['DUPLICATE', [2, 3, 4]]],
    [['DUPLICATE', [2, 3, 4, 5]]],
    [['DUPLICATE', [2, 3, 4, 5, 6]]],
  ]);
});

test('analyzes 10,000 sequential fixed-price invoices in under two seconds', t => {
  const rows = Array.from({ length: 10000 }, (_, index) => {
    const date = new Date(Date.UTC(2000, 0, index + 1)).toISOString().slice(0, 10);
    return `Acme LLC,INV-${10000 + index},${date},USD,55,55,0,55`;
  });
  const { invoices, errors } = parseCSV([header, ...rows].join('\n'));
  assert.deepEqual(errors, []);
  assert.equal(invoices.length, 10000);

  const start = performance.now();
  const { results } = analyze(invoices);
  const elapsed = performance.now() - start;
  assert.equal(results.length, 10000);
  assert.ok(elapsed < 2000, `analyze took ${elapsed.toFixed(1)} ms`);
  t.diagnostic(`analyze took ${elapsed.toFixed(1)} ms`);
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
