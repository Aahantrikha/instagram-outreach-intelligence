'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createSerialWriteQueue } = require('../backend/write-queue.js');

test('shared workbook queue serializes CRM and Meta mutation tasks and continues after a rejected task', async () => {
  const enqueueWrite = createSerialWriteQueue();
  const order = [];
  let active = 0;
  let peak = 0;
  const job = (name, delay, fail = false) => enqueueWrite(async () => {
    active += 1;
    peak = Math.max(peak, active);
    order.push(`${name}:start`);
    await new Promise(resolve => setTimeout(resolve, delay));
    order.push(`${name}:end`);
    active -= 1;
    if (fail) throw new Error('synthetic failure');
    return name;
  });
  const first = job('lead-save', 15);
  const second = job('meta-webhook', 1);
  const third = job('retry', 1, true);
  const fourth = job('lead-refresh', 1);
  assert.equal(await first, 'lead-save');
  assert.equal(await second, 'meta-webhook');
  await assert.rejects(third, /synthetic failure/);
  assert.equal(await fourth, 'lead-refresh');
  assert.equal(peak, 1);
  assert.deepEqual(order, [
    'lead-save:start', 'lead-save:end', 'meta-webhook:start', 'meta-webhook:end',
    'retry:start', 'retry:end', 'lead-refresh:start', 'lead-refresh:end',
  ]);
});
