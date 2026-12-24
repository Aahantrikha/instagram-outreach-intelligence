'use strict';

// Synthetic, offline service-path benchmark. It exercises the real HTTP server
// and Sheets CRM merge logic against in-memory Sheets; it never reads .env or
// calls Google/Meta. Use on the target laptop before live credentials are set.
const os = require('node:os');
const v8 = require('node:v8');
const { performance } = require('node:perf_hooks');
const { SCHEMAS, createSheetsCRM } = require('../backend/sheets-crm.js');
const { createCrmServer } = require('../backend/crm-server.js');
const { createSerialWriteQueue } = require('../backend/write-queue.js');

function memorySheets() {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers]]));
  const columnNumber = label => [...label].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
  return {
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const title = /^'(.+)'!/.exec(range)[1].replace(/''/g, "'");
        const values = tabs[title] || [];
        const match = /!([A-Z]+)(\d*):([A-Z]+)(\d*)$/.exec(range);
        if (!match) return structuredClone(values);
        const startRow = Number(match[2] || 1);
        const endRow = Number(match[4] || values.length);
        const startColumn = columnNumber(match[1]) - 1;
        const endColumn = columnNumber(match[3]);
        return values.slice(startRow - 1, endRow).map(row => structuredClone(row.slice(startColumn, endColumn)));
      });
    },
    async batchWriteValues(writes) {
      for (const write of writes) {
        const match = /^'(.+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        if (!match) throw new Error('Unexpected benchmark range');
        const title = match[1].replace(/''/g, "'");
        tabs[title][Number(match[2]) - 1] = structuredClone(write.values[0]);
      }
      return { totalUpdatedRows: writes.length };
    },
  };
}

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

async function main() {
  const countArg = process.argv[2] || '250';
  if (!/^\d{1,4}$/.test(countArg) || Number(countArg) < 1 || Number(countArg) > 1000) throw new Error('Usage: node scripts/benchmark-local-crm.cjs [1-1000 leads]');
  const count = Number(countArg);
  const sheets = memorySheets();
  const crm = createSheetsCRM(sheets, { id: (() => { let sequence = 0; return () => `benchmark-lead-${++sequence}`; })() });
  const token = 'synthetic-local-api-token-for-offline-benchmark';
  const extensionId = 'b'.repeat(32);
  const server = createCrmServer({ crm, token, extensionId, enqueueWrite: createSerialWriteQueue() });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  const latencies = [];
  const startedCpu = process.cpuUsage();
  const rssStart = process.memoryUsage.rss();
  let peakRss = rssStart;
  const startedAt = performance.now();
  try {
    for (let index = 0; index < count; index += 1) {
      const started = performance.now();
      const response = await fetch(`http://127.0.0.1:${address.port}/api/leads`, {
        method: 'POST',
        headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: `benchmark.creator.${index}`, displayName: `Synthetic Creator ${index}`,
          notes: 'Offline local CRM benchmark fixture', cohort: 'benchmark',
          followers: 2400, following: 200, postCount: 42,
        }),
      });
      const result = await response.json();
      if (!response.ok || result.action !== 'created') throw new Error(`Synthetic CRM request ${index + 1} failed with HTTP ${response.status}`);
      latencies.push(performance.now() - started);
      peakRss = Math.max(peakRss, process.memoryUsage.rss());
    }
    for (let index = 0; index < count; index += 1) {
      const started = performance.now();
      const response = await fetch(`http://127.0.0.1:${address.port}/api/outreach`, {
        method: 'POST',
        headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: `benchmark.creator.${index}`, eventType: 'sent_manual', channel: 'instagram',
          sentText: `Synthetic manually recorded outreach ${index}`, outcome: 'awaiting reply', occurredAt: new Date().toISOString(),
        }),
      });
      const result = await response.json();
      if (!response.ok || result.action !== 'created') throw new Error(`Synthetic outreach request ${index + 1} failed with HTTP ${response.status}`);
      latencies.push(performance.now() - started);
      peakRss = Math.max(peakRss, process.memoryUsage.rss());
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  const elapsedMs = performance.now() - startedAt;
  const cpu = process.cpuUsage(startedCpu);
  latencies.sort((a, b) => a - b);
  process.stdout.write(`${JSON.stringify({
    benchmark: 'synthetic_local_crm_http_in_memory_sheets', liveGoogleOrMetaCalls: 0,
    leadsCreated: count, manualOutreachEventsRecorded: count, historyRowsCreated: count * 5,
    platform: `${process.platform}/${process.arch}`, host: os.hostname(), node: process.version,
    totalSystemMemoryBytes: os.totalmem(), elapsedMs: Math.round(elapsedMs),
    v8HeapLimitBytes: v8.getHeapStatistics().heap_size_limit,
    requestLatencyMs: { p50: Math.round(percentile(latencies, 0.5) * 100) / 100, p95: Math.round(percentile(latencies, 0.95) * 100) / 100 },
    rssStartBytes: rssStart,
    rssPeakBytes: peakRss, cpuUserMs: Math.round(cpu.user / 1000), cpuSystemMs: Math.round(cpu.system / 1000),
  }, null, 2)}\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
