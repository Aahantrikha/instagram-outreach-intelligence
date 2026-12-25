'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { GoogleSheetsClient, parseRetryAfter, MAX_BATCH_BYTES } = require('../backend/google-sheets.js');
const { createNewWorkbook } = require('../backend/prepare-workbook.js');
const { SCHEMAS, createSheetsCRM, columnName } = require('../backend/sheets-crm.js');

const token = 'synthetic-access-token-0123456789';
const client = (fetchImpl, options = {}) => new GoogleSheetsClient({
  spreadsheetId: 'test_sheet_id_0123456789',
  getAccessToken: async () => token,
  fetchImpl,
  apiRoot: 'http://127.0.0.1:9999/v4',
  sleep: async () => {},
  ...options,
});

test('CRM connection preflight verifies Leads through the authenticated Sheets client without writes', async () => {
  let request;
  const api = client(async (url, options) => {
    request = { url: new URL(url), options };
    return Response.json({ valueRanges: [{ values: [SCHEMAS.Leads] }] });
  });
  const crm = createSheetsCRM(api);

  assert.deepEqual(await crm.checkConnection(), {
    ok: true,
    tab: 'Leads',
    headersVerified: SCHEMAS.Leads.length,
  });
  assert.equal(request.url.searchParams.get('ranges'), `'Leads'!A1:${columnName(SCHEMAS.Leads.length)}1`);
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.headers.Authorization, `Bearer ${token}`);
  assert.equal(request.options.body, undefined);
});

test('Google Sheets client rejects invalid configuration and non-HTTPS remote APIs', () => {
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'short', getAccessToken: async () => token }), /spreadsheet ID/);
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'valid_sheet_id_123', getAccessToken: async () => token, apiRoot: 'http://example.com' }), /HTTPS/);
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'valid_sheet_id_123', getAccessToken: async () => token, apiRoot: 'https://example.com/v4' }), /HTTPS/);
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'valid_sheet_id_123', getAccessToken: async () => token, apiRoot: 'https://user:pass@sheets.googleapis.com/v4' }), /HTTPS/);
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'valid_sheet_id_123', getAccessToken: async () => token, timeoutMs: 1 }), /timeout/);
  assert.throws(() => new GoogleSheetsClient({ spreadsheetId: 'valid_sheet_id_123', getAccessToken: async () => token, fetchImpl: null }), /Fetch implementation/);
});

test('single-range reads use authenticated Sheets API and return an empty array for an empty tab', async () => {
  let request;
  const api = client(async (url, options) => {
    request = { url: new URL(url), options };
    return Response.json({ range: "'Leads'!A1:AO", majorDimension: 'ROWS' });
  });
  assert.deepEqual(await api.getValues("'Leads'!A1:AO"), []);
  assert.equal(request.url.pathname, "/v4/spreadsheets/test_sheet_id_0123456789/values/'Leads'!A1%3AAO");
  assert.equal(request.url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE');
  assert.equal(request.options.headers.Authorization, `Bearer ${token}`);
  assert.equal(request.options.signal.aborted, false);
  assert.equal(request.options.body, undefined);
});

test('batch reads encode each range, keep source row order, and return empty ranges explicitly', async () => {
  let seen;
  const api = client(async url => {
    seen = new URL(url);
    return Response.json({ valueRanges: [{ values: [['lead_id', 'username']] }, {}] });
  });
  assert.deepEqual(await api.batchGetValues(["'Leads'!A1:AO", "'MetricHistory'!A1:J"]), [[['lead_id', 'username']], []]);
  assert.deepEqual(seen.searchParams.getAll('ranges'), ["'Leads'!A1:AO", "'MetricHistory'!A1:J"]);
  assert.equal(seen.searchParams.get('dateTimeRenderOption'), 'FORMATTED_STRING');
  await assert.rejects(api.batchGetValues([]), /1 to 100/);
  await assert.rejects(api.batchGetValues(['']), /Invalid spreadsheet range/);
});

test('formula reads preserve formulas and serial date values for safe reporting preflight', async () => {
  let request;
  const api = client(async (url, options) => {
    request = new URL(url);
    return Response.json({ values: [[46020, '=COUNTIF(A:A,1)']] });
  });
  assert.deepEqual(await api.getValues("'Weekly'!A2:B2", { valueRenderOption: 'FORMULA' }), [[46020, '=COUNTIF(A:A,1)']]);
  assert.equal(request.searchParams.get('valueRenderOption'), 'FORMULA');
  assert.equal(request.searchParams.get('dateTimeRenderOption'), 'SERIAL_NUMBER');
  await assert.rejects(api.getValues("'Weekly'!A2:B2", { valueRenderOption: 'bad' }), /render option/);
});

test('batch writes use RAW values so user content cannot become a formula', async () => {
  const requests = [];
  const api = client(async (url, options) => {
    const request = { url: new URL(url), options };
    requests.push(request);
    if (options.method === 'GET') return Response.json({ sheets: [
      { properties: { title: 'Leads', sheetId: 1, gridProperties: { rowCount: 1000 } } },
    ] });
    return Response.json({ totalUpdatedRows: 1, totalUpdatedCells: 2 });
  });
  const result = await api.batchWriteValues([{ range: "'Leads'!A2:B2", values: [['lead-1', '=IMPORTXML("https://x", "//x")']] }]);
  const request = requests.at(-1);
  assert.equal(result.totalUpdatedRows, 1);
  assert.equal(requests.length, 2, 'the first write loads actual tab capacity once');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789/values:batchUpdate');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), {
    valueInputOption: 'RAW',
    data: [{ range: "'Leads'!A2:B2", majorDimension: 'ROWS', values: [['lead-1', '=IMPORTXML("https://x", "//x")']] }],
  });
  await assert.rejects(api.batchWriteValues([]), /1 to 100/);
  await assert.rejects(api.batchWriteValues([{ range: 'Leads!A:A', values: [[]] }]), /Invalid spreadsheet/);
  await assert.rejects(api.batchWriteValues([{ range: 'Leads!A:A', values: [['x'.repeat(MAX_BATCH_BYTES)] ] }]), /1.8 MB/);
});

test('out-of-grid CRM writes extend only the required sheet rows before values are written', async () => {
  const calls = [];
  const api = client(async (url, options) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, options });
    if (parsed.pathname.endsWith('/values:batchGet') === false && options.method === 'GET') {
      return Response.json({ sheets: [
        { properties: { title: 'Leads', sheetId: 11, gridProperties: { rowCount: 1000 } } },
        { properties: { title: 'MetricHistory', sheetId: 12, gridProperties: { rowCount: 1000 } } },
      ] });
    }
    return Response.json({ totalUpdatedRows: 2 });
  });
  const writes = [
    { range: "'Leads'!A1001:AO1001", values: [['lead-id']] },
    { range: "'MetricHistory'!A4001:J4001", values: [['metric-id']] },
  ];
  await api.batchWriteValues(writes);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].url.searchParams.get('fields'), 'properties(timeZone),sheets.properties(title,sheetId,gridProperties(rowCount,columnCount))');
  assert.equal(calls[1].url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789:batchUpdate');
  assert.deepEqual(JSON.parse(calls[1].options.body).requests, [
    { appendDimension: { sheetId: 11, dimension: 'ROWS', length: 1 } },
    { appendDimension: { sheetId: 12, dimension: 'ROWS', length: 3001 } },
  ]);
  assert.equal(calls[2].url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789/values:batchUpdate');
  await api.batchWriteValues(writes);
  assert.equal(calls.length, 4, 'cached grid capacity avoids repeated metadata reads');
});

test('a rejected grid expansion prevents the out-of-grid values write', async () => {
  const calls = [];
  const api = client(async (url, options) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, options });
    if (options.method === 'GET') return Response.json({ sheets: [
      { properties: { title: 'Leads', sheetId: 11, gridProperties: { rowCount: 1000 } } },
    ] });
    return new Response('synthetic denied metadata detail', { status: 403 });
  });
  await assert.rejects(api.batchWriteValues([{ range: "'Leads'!A1001:AO1001", values: [['lead-id']] }]), error => {
    assert.equal(error.message, 'Google Sheets API request failed with HTTP 403');
    assert.doesNotMatch(error.message, /synthetic denied metadata detail/);
    return true;
  });
  assert.equal(calls.length, 2);
  assert.match(calls[1].url.pathname, /:batchUpdate$/);
  assert.ok(!calls.some(call => call.url.pathname.endsWith('/values:batchUpdate')));
});

test('oversized out-of-grid data is rejected before any grid metadata or mutation request', async () => {
  let requests = 0;
  const api = client(async () => { requests += 1; return Response.json({}); });
  await assert.rejects(api.batchWriteValues([{
    range: "'Leads'!A1001:AO1001",
    values: [['x'.repeat(MAX_BATCH_BYTES)]],
  }]), /1.8 MB/);
  assert.equal(requests, 0);
});

test('workbook metadata and structure updates use authenticated Google endpoints', async () => {
  const calls = [];
  const api = client(async (url, options) => {
    calls.push({ url: new URL(url), options });
    return Response.json({ sheets: [{ properties: { title: 'Leads', sheetId: 1 } }] });
  });
  assert.equal((await api.getSpreadsheetMetadata()).sheets[0].properties.title, 'Leads');
  await api.batchUpdateSpreadsheet([{ addSheet: { properties: { title: 'MetricHistory' } } }]);
  assert.match(calls[0].url.pathname, /\/spreadsheets\/test_sheet_id_0123456789$/);
  assert.equal(calls[0].url.searchParams.get('fields'), 'properties(timeZone),sheets.properties(title,sheetId,gridProperties(rowCount,columnCount))');
  assert.equal(calls[1].url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789:batchUpdate');
  assert.equal(calls[1].options.method, 'POST');
  await assert.rejects(api.batchUpdateSpreadsheet([]), /1 to 100/);
});

test('new spreadsheet creation is allowed without an ID and precreates named empty tabs', async () => {
  let request;
  const api = new GoogleSheetsClient({ getAccessToken: async () => token, fetchImpl: async (url, options) => {
    request = { url: new URL(url), options };
    return Response.json({ spreadsheetId: 'new_sheet_id_0123456789', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/new_sheet_id_0123456789/edit' });
  }, apiRoot: 'http://127.0.0.1:9999/v4' });
  const result = await api.createSpreadsheetDocument({ title: 'CRM', timeZone: 'Etc/UTC', sheets: [{ title: 'Leads', columnCount: 41 }, { title: 'Error Log', columnCount: 8 }] });
  assert.equal(result.spreadsheetId, 'new_sheet_id_0123456789');
  assert.equal(request.url.pathname, '/v4/spreadsheets');
  assert.equal(request.options.method, 'POST');
  const body = JSON.parse(request.options.body);
  assert.equal(body.properties.timeZone, 'Etc/UTC');
  assert.deepEqual(body.sheets.map(sheet => sheet.properties.title), ['Leads', 'Error Log']);
  await assert.rejects(api.getSpreadsheetMetadata(), /spreadsheet ID/);
  await assert.rejects(api.createSpreadsheetDocument({ title: 'bad', sheets: [{ title: 'same' }, { title: 'same' }] }), /1 to 100/);
});

test('new workbook creation binds the returned ID before writing header rows', async () => {
  const requests = [];
  const api = new GoogleSheetsClient({ getAccessToken: async () => token, apiRoot: 'http://127.0.0.1:9999/v4', fetchImpl: async (url, options) => {
    requests.push({ url: new URL(url), options });
    if (requests.length === 1) return Response.json({ spreadsheetId: 'new_sheet_id_0123456789', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/new_sheet_id_0123456789/edit' });
    if (options.method === 'GET') return Response.json({ sheets: [
      { properties: { title: 'Leads', sheetId: 1, gridProperties: { rowCount: 1000 } } },
    ] });
    return Response.json({ totalUpdatedRows: 1 });
  } });
  const result = await createNewWorkbook(api, 'CRM', [{ title: 'Leads', headers: ['lead_id', 'username'] }]);
  assert.equal(api.spreadsheetId, result.spreadsheetId);
  assert.equal(requests[0].url.pathname, '/v4/spreadsheets');
  assert.equal(requests[1].options.method, 'GET');
  assert.equal(requests[2].url.pathname, '/v4/spreadsheets/new_sheet_id_0123456789/values:batchUpdate');
  assert.equal(JSON.parse(requests[2].options.body).data[0].range, "'Leads'!A1:B1");
});

test('writes to a resized tab use its actual row count before extending the grid', async () => {
  const calls = [];
  const api = client(async (url, options) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, options });
    if (options.method === 'GET') return Response.json({ sheets: [
      { properties: { title: 'Leads', sheetId: 11, gridProperties: { rowCount: 1 } } },
    ] });
    return Response.json({ totalUpdatedRows: 1 });
  });
  await api.batchWriteValues([{ range: "'Leads'!A2:AO2", values: [['lead-id']] }]);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789:batchUpdate');
  assert.deepEqual(JSON.parse(calls[1].options.body).requests, [
    { appendDimension: { sheetId: 11, dimension: 'ROWS', length: 1 } },
  ]);
  assert.equal(calls[2].url.pathname, '/v4/spreadsheets/test_sheet_id_0123456789/values:batchUpdate');
});

test('retries only transient statuses with bounded backoff and never leaks provider bodies', async () => {
  let calls = 0;
  const waits = [];
  const api = client(async () => {
    calls += 1;
    if (calls === 1) return new Response('transient token body', { status: 429, headers: { 'retry-after': '2' } });
    return Response.json({ values: [['ok']] });
  }, { sleep: async ms => waits.push(ms), random: () => 0.5 });
  assert.deepEqual(await api.getValues('Leads!A1:A'), [['ok']]);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [2000]);

  const failing = client(async () => new Response('sensitive caller payload', { status: 403 }), { maxRetries: 2 });
  await assert.rejects(failing.getValues('Leads!A1:A'), error => {
    assert.equal(error.message, 'Google Sheets API request failed with HTTP 403');
    assert.doesNotMatch(error.message, /sensitive caller payload/);
    return true;
  });
});

test('bounds network retries and rejects a broken access-token provider', async () => {
  let calls = 0;
  const api = client(async () => { calls += 1; throw new Error('token=must-not-be-logged'); }, { maxRetries: 2 });
  await assert.rejects(api.getValues('Leads!A1:A'), /network error/);
  assert.equal(calls, 3);
  const badToken = new GoogleSheetsClient({ spreadsheetId: 'test_sheet_id_0123456789', getAccessToken: async () => 'short-token', fetchImpl: async () => assert.fail('must not request with invalid token') });
  await assert.rejects(badToken.getValues('Leads!A1:A'), /invalid token/);
});

test('Retry-After accepts seconds and dates, and rejects junk', () => {
  assert.equal(parseRetryAfter('1.5'), 1500);
  assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT'), 0);
  assert.equal(parseRetryAfter('later'), null);
});
