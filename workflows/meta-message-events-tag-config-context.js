// n8n Code node source: carry the event context across the settings read.
const previous = $('Bundle Prior Outreach For Draft').item.json;
const row = $json && typeof $json === 'object' ? $json : {};
return { json: { ...previous, context_row: row } };
