(function () {
  const headers = 'vendor,invoice_number,invoice_date,currency,line_items,subtotal,tax,total'.split(',');

  function parseMoney(value) {
    const match = /^([+-]?)((?:\d+|\d{1,3}(?:,\d{3})+))(?:\.(\d{1,2}))?$/.exec(value.trim());
    if (!match) return null;
    const cents = Number(match[1] + match[2].replace(/,/g, '') + (match[3] || '').padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents || 0 : null;
  }

  function parseCSV(text) {
    const invoices = [];
    const errors = [];
    const records = [];
    let fields = [];
    let field = '';
    let state = 'start';
    let malformed = false;
    let blank = true;

    function finishField() {
      fields.push(field);
      field = '';
      state = 'start';
    }

    function finishRecord() {
      finishField();
      records.push({ fields, malformed, blank });
      fields = [];
      malformed = false;
      blank = true;
    }

    text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (state === 'quoted') {
        if (char !== '"') field += char;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else state = 'closed';
      } else if (char === '\r' || char === '\n') {
        finishRecord();
        if (char === '\r' && text[i + 1] === '\n') i++;
      } else if (char === ',') {
        blank = false;
        finishField();
      } else if (char === '"' && state === 'start') {
        blank = false;
        state = 'quoted';
      } else {
        if (char === '"' || state === 'closed') malformed = true;
        if (char.trim()) blank = false;
        field += char;
        state = 'plain';
      }
    }
    if (state === 'quoted') malformed = true;
    if (fields.length || state !== 'start') finishRecord();

    const headerIndex = records.findIndex(record => !record.blank);
    const header = records[headerIndex];
    const names = header?.fields.map(value => value.trim().toLowerCase()) || [];
    const columns = headers.map(name => names.indexOf(name));
    if (!header || header.malformed || columns.includes(-1)) {
      return { invoices, errors: [{ row: 1, message: 'Missing or invalid required CSV headers.' }] };
    }

    for (let index = headerIndex + 1; index < records.length; index++) {
      const { fields, malformed, blank } = records[index];
      const row = index - headerIndex + 1;
      if (blank) continue;
      if (malformed || fields.length !== names.length) {
        errors.push({ row, message: malformed ? 'Invalid CSV quoting.' : 'Wrong number of columns.' });
        continue;
      }
      const [vendor, invoiceNumber, invoiceDate, currency, items, ...amounts] =
        columns.map(column => fields[column].trim());
      const [subtotal, tax, total] = amounts.map(parseMoney);
      const lineItems = items ? items.split(';').map(parseMoney) : [];
      const invalid = [[subtotal, 'subtotal'], [tax, 'tax'], [total, 'total'],
        ...lineItems.map(amount => [amount, 'line_items'])].find(([amount]) => amount === null);
      if (invalid) {
        errors.push({ row, message: 'Invalid or missing money value in ' + invalid[1] + '.' });
        continue;
      }
      invoices.push({ row, vendor, invoiceNumber, invoiceDate, currency, lineItems, subtotal, tax, total });
    }
    return { invoices, errors };
  }

  function formatCents(cents) {
    const digits = String(BigInt(cents) < 0n ? -BigInt(cents) : BigInt(cents)).padStart(3, '0');
    const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (cents < 0 ? '-' : '') + whole + '.' + digits.slice(-2);
  }

  function normalize(value) {
    return value.toLowerCase().replace(/[\p{P}\s]/gu, '');
  }

  function normalizeVendor(vendor) {
    const words = vendor.toLowerCase()
      .replace(/\b(?:[a-z]\.)+[a-z]\b/g, abbreviation => abbreviation.replace(/\./g, ''))
      .replace(/\p{P}/gu, ' ')
      .trim();
    return normalize(words.replace(/(?:\s+(?:inc|llc|ltd|co|corp|company|gmbh))+$/, ''));
  }

  function nearNumberKey(numberKey) {
    return numberKey.replace(/\d+/g, digits => digits.replace(/^0+(?=\d)/, ''));
  }

  function* transposedNumberKeys(numberKey) {
    const characters = Array.from(numberKey);
    for (let index = 0; index < characters.length - 1; index++) {
      const first = characters[index];
      const second = characters[index + 1];
      if (first === second) continue;
      characters[index] = second;
      characters[index + 1] = first;
      yield characters.join('');
      characters[index] = first;
      characters[index + 1] = second;
    }
  }

  function indexEntry(index, key, entry) {
    const entries = index.get(key);
    if (entries) entries.push(entry);
    else index.set(key, [entry]);
  }

  function nearDuplicateRows(group, numberKey, nearKey, invoiceDate) {
    const candidates = new Set(group.byCanonicalNumber.get(nearKey));
    // A swap preserves the digit sum, so the numeric parts cannot differ by exactly one.
    for (const variant of transposedNumberKeys(numberKey)) {
      const entries = group.byNumber.get(variant);
      if (entries) for (const entry of entries) candidates.add(entry);
    }
    return [...candidates]
      .filter(entry => entry.numberKey !== numberKey && entry.invoiceDate !== invoiceDate)
      .sort((first, second) => first.position - second.position)
      .map(entry => entry.row);
  }

  function analyze(invoices) {
    const summary = { total: invoices.length, flagged: 0, clean: 0, duplicates: 0, mathErrors: 0, atRisk: {} };
    const risk = new Map();
    const byNumber = new Map();
    const byAmount = new Map();
    const results = invoices.map((invoice, position) => {
      const { row, vendor, invoiceNumber, invoiceDate, currency, lineItems, subtotal, tax, total } = invoice;
      const issues = [];
      const add = (code, severity, message, relatedRows = []) => issues.push({ code, severity, message, relatedRows });
      const vendorKey = normalizeVendor(vendor);
      const numberKey = normalize(invoiceNumber);
      const expectedTotal = BigInt(subtotal) + BigInt(tax);
      const enteredTotal = BigInt(total);
      const difference = expectedTotal - enteredTotal;
      const creditNote = expectedTotal < 0n && enteredTotal < 0n;
      if (creditNote) {
        add('CREDIT_NOTE', 'low', 'Credit note for -' + formatCents(-total) + ' ' + currency.trim() + '. Check it is linked to an original invoice.');
      }
      const missing = [[vendorKey, 'vendor'], [numberKey, 'invoice number'],
        [invoiceDate.trim(), 'invoice date'], [currency.trim(), 'currency']]
        .filter(([value]) => !value).map(([, label]) => label);
      let fullRisk = false;
      if (missing.length) {
        add('MISSING_FIELD', 'medium', 'Row ' + row + ' is missing ' + missing.join(', ') + '.');
      } else {
        const numberGroup = JSON.stringify([vendorKey, numberKey, creditNote]);
        const amountGroup = JSON.stringify([vendorKey, currency, total]);
        const previousNumbers = byNumber.get(numberGroup) || [];
        let group = byAmount.get(amountGroup);
        if (!group) {
          group = { byDate: new Map(), byNumber: new Map(), byCanonicalNumber: new Map() };
          byAmount.set(amountGroup, group);
        }
        const sameAmount = entry => entry.currency === currency && entry.total === total;
        const duplicates = previousNumbers.filter(sameAmount).map(entry => entry.row);
        const reused = creditNote ? [] : previousNumbers.filter(entry => !sameAmount(entry)).map(entry => entry.row);
        const nearKey = nearNumberKey(numberKey);
        const previousOnDate = group.byDate.get(invoiceDate) || [];
        const likely = previousOnDate.filter(entry => entry.numberKey !== numberKey).map(entry => entry.row);
        const near = nearDuplicateRows(group, numberKey, nearKey, invoiceDate);
        if (duplicates.length) add('DUPLICATE', 'high', 'This invoice matches row(s) ' + duplicates.join(', ') + '.', duplicates);
        if (reused.length) add('NUMBER_REUSED', 'high', 'The invoice number was used with a different total or currency in row(s) ' + reused.join(', ') + '.', reused);
        if (likely.length) add('LIKELY_DUPLICATE', 'medium', 'The date and total match row(s) ' + likely.join(', ') + ', which used a different invoice number.', likely);
        if (near.length) add('NEAR_DUPLICATE_NUMBER', 'medium', 'The invoice number is similar to row(s) ' + near.join(', ') + ' for the same total and currency.', near);
        fullRisk = Boolean(duplicates.length || likely.length || near.length);
        if (fullRisk || reused.length) summary.duplicates++;
        previousNumbers.push(invoice);
        byNumber.set(numberGroup, previousNumbers);
        const entry = { row, numberKey, invoiceDate, position };
        indexEntry(group.byDate, invoiceDate, entry);
        indexEntry(group.byNumber, numberKey, entry);
        indexEntry(group.byCanonicalNumber, nearKey, entry);
      }

      const lineSum = lineItems.reduce((sum, cents) => sum + BigInt(cents), 0n);
      const linesMismatch = lineItems.length > 0 && lineSum !== BigInt(subtotal);
      if (linesMismatch) add('LINES_MISMATCH', 'medium', 'Line items add up to ' + formatCents(lineSum) + ', but the subtotal is ' + formatCents(subtotal) + '.');
      if (difference) add('TOTAL_MISMATCH', 'high', 'Subtotal plus tax is ' + formatCents(expectedTotal) + ', but the total is ' + formatCents(total) + '.');
      if (linesMismatch || difference) summary.mathErrors++;
      if (issues.length) summary.flagged++;
      const mismatchExposure = difference < 0n ? -difference : difference;
      const exposure = fullRisk && expectedTotal > 0n && enteredTotal > 0n ? enteredTotal : mismatchExposure;
      if (!creditNote && exposure) risk.set(currency, (risk.get(currency) || 0n) + exposure);
      return { invoice, issues };
    });
    summary.clean = summary.total - summary.flagged;
    summary.atRisk = Object.fromEntries([...risk].filter(([, cents]) => cents).map(([currency, cents]) => [currency, Number(cents)]));
    return { results, summary };
  }

  function toReportCSV(results, decisions = {}) {
    const rows = ['row,vendor,invoice_number,currency,total,issues,decision,note'];
    const escape = value => {
      let cell = String(value);
      if (/^[=+\-@\t\r]/.test(cell)) cell = "'" + cell;
      return /[",\r\n]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
    };
    for (const { invoice, issues } of results) {
      if (!issues.length) continue;
      const { row, vendor, invoiceNumber, currency, total } = invoice;
      const { status = 'pending', note = '' } = Object.hasOwn(decisions, row) ? decisions[row] : {};
      rows.push([row, vendor, invoiceNumber, currency, formatCents(total),
        issues.map(issue => issue.code).join('; '), status, note].map(escape).join(','));
    }
    return rows.join('\r\n');
  }

  const SAMPLE_CSV = `vendor,invoice_number,invoice_date,currency,line_items,subtotal,tax,total
Juniper Office Supply,JO-104,2026-10-02,USD,120.00;30.00,150.00,12.00,162.00
JUNIPER OFFICE SUPPLY.,jo 104,2026-10-03,USD,120.00;30.00,150.00,12.00,162.00
Harbor Finch Courier,HF-212,2026-10-04,USD,80.00,80.00,6.40,86.40
Harbor Finch Courier,HF-213,2026-10-04,USD,80.00,80.00,6.40,86.40
Birch Lantern Printing,BL-52,2026-10-05,USD,240.00,240.00,19.20,259.20
Birch Lantern Printing,BL-52,2026-10-06,USD,260.00,260.00,20.80,280.80
Mossbridge Cleaning,MC-118,2026-10-07,USD,115.00;50.00,175.00,14.00,189.00
Copper Reed Catering,CR-306,2026-10-08,USD,300.00,300.00,24.00,330.00
Alder Kite Telecom,AK-91,2026-10-09,USD,,95.00,7.60,102.60
Maple Quill Paper,MQ-405,2026-10-10,USD,40.00;23.00,63.00,5.04,68.04
Stone Fern Repairs,SF-77,2026-10-11,USD,125.00;75.00,200.00,16.00,216.00
Silver Wren Storage,SW-23,2026-10-12,USD,475.00,475.00,38.00,513.00`;

  const api = { parseCSV, analyze, formatCents, toReportCSV, SAMPLE_CSV };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InvoiceRules = api;
})();
