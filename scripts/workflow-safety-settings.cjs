'use strict';

// These settings reduce retained run data after production execution. They do
// not prevent n8n from writing initial inputs, and manual/editor runs may retain
// data after soft deletion. See docs/error-handling.md for the boundary.
const SAFE_EXECUTION_SETTINGS = Object.freeze({
  saveDataErrorExecution: 'none',
  saveDataSuccessExecution: 'none',
  saveManualExecutions: false,
  saveExecutionProgress: false,
});

function applySafeExecutionSettings(workflow) {
  if (!workflow || typeof workflow !== 'object') throw new TypeError('Expected an n8n workflow object');
  workflow.settings = {
    ...workflow.settings,
    ...SAFE_EXECUTION_SETTINGS,
  };
  return workflow;
}

module.exports = { SAFE_EXECUTION_SETTINGS, applySafeExecutionSettings };
