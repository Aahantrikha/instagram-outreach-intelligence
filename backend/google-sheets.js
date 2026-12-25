'use strict';

const DEFAULT_API_ROOT = 'https://sheets.googleapis.com/v4';
const MAX_RETRIES = 4;
const MAX_BATCH_BYTES = 1_800_000;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function parseRetryAfter(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30_000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.min(Math.max(0, at - Date.now()), 30_000) : null;
}

class GoogleSheetsClient {
  constructor({ spreadsheetId, getAccessToken, fetchImpl = globalThis.fetch, apiRoot = DEFAULT_API_ROOT,
    timeoutMs = 15_000, maxRetries = MAX_RETRIES, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    random = Math.random } = {}) {
    if (spreadsheetId !== undefined && spreadsheetId !== '' && (typeof spreadsheetId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(spreadsheetId))) {
      throw new Error('A valid Google spreadsheet ID is required');
    }
    if (typeof getAccessToken !== 'function') throw new Error('Google Sheets access-token provider is required');
    if (typeof fetchImpl !== 'function') throw new Error('Fetch implementation is required');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) throw new Error('Invalid Google API timeout');
    if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 8) throw new Error('Invalid Google API retry count');
    const root = new URL(apiRoot);
    const localApi = (root.protocol === 'http:' || root.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]'].includes(root.hostname);
    if ((root.protocol !== 'https:' && !localApi) || (!localApi && root.hostname !== 'sheets.googleapis.com')
      || root.username || root.password || root.search || root.hash) {
      throw new Error('Google Sheets API must use HTTPS');
    }
    this.spreadsheetId = spreadsheetId || '';
    this.getAccessToken = getAccessToken;
    this.fetch = fetchImpl;
    this.apiRoot = root.href.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.sleep = sleep;
    this.random = random;
    this.gridRows = new Map();
    this.gridSheetIds = new Map();
    this.gridMetadataLoaded = false;
  }

  spreadsheetPath(suffix) {
    if (!this.spreadsheetId) throw new Error('A Google spreadsheet ID is required for this request');
    return `${this.apiRoot}/spreadsheets/${encodeURIComponent(this.spreadsheetId)}/${suffix}`;
  }

  async createSpreadsheetDocument({ title, timeZone = 'Etc/UTC', sheets } = {}) {
    if (this.spreadsheetId) throw new Error('Use a Sheets client without an ID to create a new spreadsheet');
    if (typeof title !== 'string' || !title.trim() || title.length > 100 || /[\r\n]/.test(title)) throw new Error('Invalid new spreadsheet title');
    if (!Array.isArray(sheets) || sheets.length < 1 || sheets.length > 100
      || sheets.some(sheet => !sheet || typeof sheet.title !== 'string' || !sheet.title.trim() || sheet.title.length > 100 || /[\\/:?*\[\]]/.test(sheet.title))
      || new Set(sheets.map(sheet => sheet?.title)).size !== sheets.length) {
      throw new Error('Provide 1 to 100 spreadsheet tabs');
    }
    const body = {
      properties: { title: title.trim(), timeZone },
      sheets: sheets.map((sheet, index) => ({ properties: {
        title: sheet.title,
        index,
        gridProperties: { rowCount: 1000, columnCount: Math.max(1, sheet.columnCount || 1) },
      } })),
    };
    return this.request(`${this.apiRoot}/spreadsheets`, { method: 'POST', body });
  }

  async getSpreadsheetMetadata() {
    if (!this.spreadsheetId) throw new Error('A Google spreadsheet ID is required for this request');
    const query = new URLSearchParams({ fields: 'properties(timeZone),sheets.properties(title,sheetId,gridProperties(rowCount,columnCount))' });
    return this.request(`${this.apiRoot}/spreadsheets/${encodeURIComponent(this.spreadsheetId)}?${query}`);
  }

  async batchUpdateSpreadsheet(requests) {
    if (!this.spreadsheetId) throw new Error('A Google spreadsheet ID is required for this request');
    if (!Array.isArray(requests) || requests.length < 1 || requests.length > 100) throw new Error('Provide 1 to 100 spreadsheet structure changes');
    if (requests.some(request => !request || typeof request !== 'object' || Array.isArray(request))) throw new Error('Invalid spreadsheet structure change');
    return this.request(`${this.apiRoot}/spreadsheets/${encodeURIComponent(this.spreadsheetId)}:batchUpdate`, { method: 'POST', body: { requests } });
  }

  async request(url, { method = 'GET', body } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      const token = await this.getAccessToken();
      if (typeof token !== 'string' || token.length < 16 || /[\r\n]/.test(token)) {
        throw new Error('Google Sheets access-token provider returned an invalid token');
      }
      let response;
      try {
        response = await this.fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (attempt >= this.maxRetries) throw new Error(`Google Sheets request failed (${error?.name === 'TimeoutError' ? 'timeout' : 'network error'})`);
        await this.backoff(attempt, null);
        continue;
      }

      if (response.ok) {
        if (response.status === 204) return {};
        try { return await response.json(); }
        catch { throw new Error('Google Sheets API returned invalid JSON'); }
      }
      if (RETRYABLE_STATUS.has(response.status) && attempt < this.maxRetries) {
        await this.backoff(attempt, response.headers?.get?.('retry-after'));
        continue;
      }
      // Do not return the body: Google error payloads can include caller input.
      throw new Error(`Google Sheets API request failed with HTTP ${response.status}`);
    }
  }

  async backoff(attempt, retryAfter) {
    const serverDelay = parseRetryAfter(retryAfter);
    if (serverDelay !== null) return this.sleep(serverDelay);
    const ceiling = Math.min(1_000 * (2 ** attempt), 8_000);
    return this.sleep(Math.floor(this.random() * ceiling));
  }

  async getValues(range, { valueRenderOption = 'UNFORMATTED_VALUE' } = {}) {
    if (!['FORMATTED_VALUE', 'UNFORMATTED_VALUE', 'FORMULA'].includes(valueRenderOption)) throw new Error('Invalid spreadsheet value render option');
    const dateTimeRenderOption = valueRenderOption === 'FORMULA' ? 'SERIAL_NUMBER' : 'FORMATTED_STRING';
    const query = new URLSearchParams({ valueRenderOption, dateTimeRenderOption });
    const url = `${this.spreadsheetPath(`values/${encodeURIComponent(range)}`)}?${query}`;
    const result = await this.request(url);
    return Array.isArray(result.values) ? result.values : [];
  }

  async batchGetValues(ranges, { valueRenderOption = 'UNFORMATTED_VALUE' } = {}) {
    if (!Array.isArray(ranges) || ranges.length < 1 || ranges.length > 100) throw new Error('Provide 1 to 100 spreadsheet ranges');
    if (ranges.some(range => typeof range !== 'string' || !range.trim() || range.length > 500)) throw new Error('Invalid spreadsheet range');
    if (!['FORMATTED_VALUE', 'UNFORMATTED_VALUE', 'FORMULA'].includes(valueRenderOption)) throw new Error('Invalid spreadsheet value render option');
    const dateTimeRenderOption = valueRenderOption === 'FORMULA' ? 'SERIAL_NUMBER' : 'FORMATTED_STRING';
    const query = new URLSearchParams({ valueRenderOption, dateTimeRenderOption });
    for (const range of ranges) query.append('ranges', range);
    const result = await this.request(`${this.spreadsheetPath('values:batchGet')}?${query}`);
    return Array.isArray(result.valueRanges) ? result.valueRanges.map(item => Array.isArray(item.values) ? item.values : []) : [];
  }

  async batchWriteValues(data) {
    if (!Array.isArray(data) || data.length < 1 || data.length > 100) throw new Error('Provide 1 to 100 spreadsheet writes');
    for (const item of data) {
      if (!item || typeof item.range !== 'string' || !item.range.trim() || item.range.length > 500
        || !Array.isArray(item.values) || item.values.length < 1 || item.values.length > 10_000
        || item.values.some(row => !Array.isArray(row) || row.length < 1 || row.length > 500)) {
        throw new Error('Invalid spreadsheet write range or values');
      }
    }
    const body = {
      valueInputOption: 'RAW',
      data: data.map(({ range, values }) => ({ range, majorDimension: 'ROWS', values })),
    };
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BATCH_BYTES) throw new Error('Google Sheets batch exceeds the 1.8 MB safety limit');
    await this.ensureWriteCapacity(data);
    return this.request(`${this.spreadsheetPath('values:batchUpdate')}`, { method: 'POST', body });
  }

  async ensureWriteCapacity(data) {
    const requiredRows = new Map();
    for (const item of data) {
      const match = /^'((?:[^']|'')+)'![A-Z]+(\d+):[A-Z]+(\d+)$/.exec(item.range);
      if (!match) continue;
      const title = match[1].replace(/''/g, "'");
      const row = Math.max(Number(match[2]), Number(match[3]));
      if (!Number.isSafeInteger(row) || row < 1) throw new Error('Invalid Google Sheets row number');
      requiredRows.set(title, Math.max(requiredRows.get(title) || 0, row));
    }
    if (requiredRows.size === 0) return;
    if (!this.gridMetadataLoaded) {
      const metadata = await this.getSpreadsheetMetadata();
      for (const sheet of metadata.sheets || []) {
        const properties = sheet.properties || {};
        if (typeof properties.title === 'string' && Number.isSafeInteger(properties.sheetId)
          && Number.isSafeInteger(properties.gridProperties?.rowCount)) {
          this.gridRows.set(properties.title, properties.gridProperties.rowCount);
          this.gridSheetIds.set(properties.title, properties.sheetId);
        }
      }
      this.gridMetadataLoaded = true;
    }
    const requests = [];
    const updates = [];
    for (const [title, needed] of requiredRows) {
      const current = this.gridRows.get(title);
      const sheetId = this.gridSheetIds.get(title);
      if (!Number.isSafeInteger(current) || !Number.isSafeInteger(sheetId)) {
        throw new Error(`Google Sheet tab metadata is missing for ${title}`);
      }
      if (needed > current) {
        requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: needed - current } });
        updates.push([title, needed]);
      }
    }
    if (requests.length) {
      await this.batchUpdateSpreadsheet(requests);
      for (const [title, rowCount] of updates) this.gridRows.set(title, rowCount);
    }
  }
}

module.exports = { GoogleSheetsClient, parseRetryAfter, MAX_BATCH_BYTES };
