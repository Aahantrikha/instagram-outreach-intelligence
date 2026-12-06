// n8n Code node source: attach only an exact account-scoped authorized mapping.
const incoming = $('Classify Message Events').item.json;
const candidate = $input.item?.json ?? {};
const matches = String(candidate.platform_user_id || '') === String(incoming.platform_user_id || '')
  && String(candidate.account_id || '') === String(incoming.account_id || '');
const match = matches ? candidate : {};
const escapeCell = value => {
  const text = typeof value === 'string' ? value : '';
  return /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
};
return { json: {
  ...incoming,
  lead_id: escapeCell(match.lead_id || ''),
  username: escapeCell(match.username || ''),
} };
