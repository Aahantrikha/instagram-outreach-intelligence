// n8n Code node source: project only safe, actionable metadata from Error Trigger.
const event = $json ?? {};
const execution = event.execution ?? {};
const workflow = event.workflow ?? {};
const allowedWorkflows = /*__ALLOWED_WORKFLOWS__*/;
const allowedNodes = /*__ALLOWED_NODES__*/;

const stableId = value => {
  const text = String(value ?? '').trim();
  return /^[A-Za-z0-9_.-]{1,100}$/.test(text) ? text : '';
};
const workflowId = stableId(workflow.id);
const executionId = stableId(execution.id);
if (!workflowId || !executionId) throw new Error('Error event is missing stable execution identifiers');

const requestedWorkflowName = typeof workflow.name === 'string' ? workflow.name : '';
const requestedNodeName = typeof execution.lastNodeExecuted === 'string' ? execution.lastNodeExecuted : '';
const workflowName = allowedWorkflows.includes(requestedWorkflowName) ? requestedWorkflowName : 'Unrecognized workflow';
const nodeName = allowedNodes.includes(requestedNodeName) ? requestedNodeName : 'Unknown node';
const cell = value => /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;

return { json: {
  error_id: cell(`${workflowId}|${executionId}`),
  // Error Trigger does not expose a dependable failure timestamp in its public
  // payload. This is explicitly the time the redacted event was recorded.
  occurred_at: new Date().toISOString(),
  workflow_name: cell(workflowName),
  node_name: cell(nodeName),
  execution_id: cell(executionId),
  // Raw provider messages, stack traces, URLs, webhook payloads and credential
  // data are intentionally omitted. Do not infer retryability without evidence.
  error_code: 'workflow_execution_failed',
  retryable: 'unknown',
  resolution_status: 'open',
} };
