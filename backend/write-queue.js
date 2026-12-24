'use strict';

// Serialize all mutations to the same Google workbook inside one process.
// Google Sheets has no uniqueness constraint or transaction for append rows.
function createSerialWriteQueue() {
  let tail = Promise.resolve();
  return task => {
    if (typeof task !== 'function') return Promise.reject(new Error('Write queue requires a task'));
    const current = tail.then(task, task);
    tail = current.then(() => undefined, () => undefined);
    return current;
  };
}

module.exports = { createSerialWriteQueue };
