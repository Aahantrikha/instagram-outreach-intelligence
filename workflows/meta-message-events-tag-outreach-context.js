// n8n Code node source: carry the event context across the outreach lookup.
const previous = $('Bundle Contact Message History For Draft').item.json;
const row = $json && typeof $json === 'object' ? $json : {};
return { json: { ...previous, context_row: row } };
