// Run once from Extensions > Apps Script in the target spreadsheet, then rerun
// whenever the reporting scaffold needs repair. This creates no sample CRM rows.
function setupOutreachReporting() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this script from the target Google spreadsheet.');
  if (ss.getSpreadsheetTimeZone() !== 'Etc/UTC') {
    throw new Error('Set File > Settings > Time zone to Etc/UTC before running the reporting initializer; no reporting changes were made.');
  }

  // Check every occupied reporting cell this initializer may rewrite before it
  // creates tabs, changes headers, or writes formulas.
  preflightReportingScaffold_(ss);

  const schemas = {
    Leads: ['lead_id','username','profile_url','display_name','bio','status','cohort','source','notes','follower_count','following_count','metrics_source','metrics_observed_at','created_at','updated_at','last_contacted_at','last_replied_at','next_follow_up_at','instagram_account_id','post_count','follower_source','follower_observed_at','following_source','following_observed_at','post_source','post_observed_at','bio_source','bio_observed_at','display_name_source','display_name_observed_at','instagram_account_id_source','instagram_account_id_observed_at','account_type','account_type_source','account_type_observed_at','is_verified','verified_source','verified_observed_at','follower_following_ratio','ratio_source','ratio_observed_at'],
    OutreachHistory: ['outreach_id','lead_id','username','occurred_at','event_type','channel','draft_text','sent_text','approval_at','approval_by','outcome','source','notes','created_at','contact_key','provider_message_id','account_id','platform_user_id'],
    MessageEvents: ['provider_event_id','lead_id','username','conversation_id','provider_message_id','direction','event_at','received_at','message_text','message_type','classification','classification_confidence','classification_source','classification_reviewed','follow_up_draft_id','processing_status','error_code','platform_user_id','account_id','triage_schema_version','intent','sentiment','summary','follow_up_needed','suggested_follow_up_date','priority','suggested_reply','reply_to_message_id','original_outreach_id','linkage_source','response_time_seconds','response_time_source'],
    MessageReceipts: ['receipt_event_id','account_id','sender_id','recipient_id','event_at','received_at','read_payload_json'],
    MetricHistory: ['metric_observation_id','lead_id','username','observed_at','metric_name','metric_value','source','source_reference','verified_by','created_at'],
    IdentityMap: ['platform_user_id','lead_id','username','account_id','mapped_at','mapped_by','source','notes'],
    UsernameHistory: ['username_change_id','lead_id','previous_username','current_username','changed_at','source','confirmed_by','created_at'],
    Weekly: ['week_start','new_leads','outreach_sent_manual','inbound_replies','qualified_leads','converted_leads','reply_rate','conversion_rate','computed_at','drafts_created','drafts_sent_from_weekly_cohort','draft_to_manual_send_rate','linked_responses','average_response_time_seconds'],
    Cohorts: ['period_start','period_end','cohort','leads_added','contacted','replied','qualified','converted','reply_rate','conversion_rate','computed_at','leads_with_follower_count','average_follower_count','follower_0_999','follower_1000_9999','follower_10000_99999','follower_100000_plus','drafts_created_in_period','drafts_sent_from_period_cohort','draft_to_manual_send_rate','linked_responses','average_response_time_seconds'],
    Dashboard: ['metric','value','definition','computed_at'],
    Configuration: ['setting_key','setting_value_non_secret','description','updated_at'],
    'Error Log': ['error_id','occurred_at','workflow_name','node_name','execution_id','error_code','retryable','resolution_status'],
  };

  Object.keys(schemas).forEach(name => ensureReportingTab_(ss, name, schemas[name]));
  ensureCompatibilityViews_(ss);
  setupWeeklyTab_(ss.getSheetByName('Weekly'));
  setupCohortsTab_(ss.getSheetByName('Cohorts'));
  setupDashboardTab_(ss.getSheetByName('Dashboard'));
  return 'Reporting tabs initialized. No CRM sample data was added.';
}

function ensureReportingTab_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const lastRow = sheet.getLastRow();
  const existing = sheet.getLastColumn() ? sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0] : [];
  if (!existing.length || existing.every(value => value === '')) {
    if (lastRow > 0) throw new Error(name + ' has rows but no recognizable header; refusing to overwrite it.');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else if (headers.some((value, index) => existing[index] !== value)) {
    throw new Error(name + ' header mismatch. Expected: ' + headers.join(','));
  }
  sheet.setFrozenRows(1);
  if (!sheet.getFilter()) sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), headers.length).createFilter();
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8eef8');
}

function preflightReportingScaffold_(ss) {
  const weekly = ss.getSheetByName('Weekly');
  if (weekly) {
    assertSafeWeeklyDates_(weekly);
    assertSafeFormulaGrid_(weekly, 2, 2, weeklyFormulaRows_(52), 'Weekly!B2:N53');
  }
  const cohorts = ss.getSheetByName('Cohorts');
  if (cohorts) {
    const formulas = cohortFormulaRows_(500);
    assertSafeFormulaGrid_(cohorts, 2, 1, formulas.map(row => row.slice(0, 2)), 'Cohorts!A2:B501');
    assertSafeFormulaGrid_(cohorts, 2, 3, [[cohortListFormula_()]], 'Cohorts!C2');
    assertSafeFormulaGrid_(cohorts, 2, 4, formulas.map(row => row.slice(2)), 'Cohorts!D2:V501');
    // C3:C501 is a formula spill output range. Setup never writes or clears it.
  }
  const dashboard = ss.getSheetByName('Dashboard');
  if (dashboard) assertSafeDashboard_(dashboard);
  preflightCompatibilityViews_(ss);
}

function compatibilityViews_() {
  return [
    { alias: 'Master Leads', source: 'Leads', lastColumn: 'AO' },
    { alias: 'Message History', source: 'MessageEvents', lastColumn: 'AF' },
    { alias: 'Profile History', source: 'MetricHistory', lastColumn: 'J' },
    { alias: 'Weekly Tracker', source: 'Weekly', lastColumn: 'N' },
    { alias: 'Follow-ups', source: 'OutreachHistory', lastColumn: 'R' },
  ].map(view => ({ ...view, formula: `=ARRAYFORMULA('${view.source}'!A:${view.lastColumn})` }));
}

function preflightCompatibilityViews_(ss) {
  for (const view of compatibilityViews_()) {
    const alias = ss.getSheetByName(view.alias);
    if (!alias) continue;
    if (alias.getLastRow() === 0 && alias.getLastColumn() === 0) continue;
    const source = ss.getSheetByName(view.source);
    if (!source) throw new Error(`${view.alias} exists but canonical source tab ${view.source} is missing; no reporting changes were made.`);
    const formula = alias.getRange(1, 1).getFormulas()[0][0];
    if (formula !== view.formula) throw new Error(`${view.alias}!A1 is not the expected read-only view formula; no reporting changes were made.`);
    const rows = Math.max(1, source.getLastRow(), alias.getLastRow());
    const columns = Math.max(1, source.getLastColumn(), alias.getLastColumn());
    const aliasRange = alias.getRange(1, 1, rows, columns);
    const aliasFormulas = aliasRange.getFormulas();
    const aliasValues = aliasRange.getValues();
    const sourceValues = source.getRange(1, 1, rows, columns).getValues();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        if (r === 0 && c === 0) continue;
        if (aliasFormulas[r][c]) throw new Error(`${view.alias} contains a custom formula outside its view anchor; no reporting changes were made.`);
        if (!sameSheetValue_(aliasValues[r][c], sourceValues[r][c])) {
          throw new Error(`${view.alias} contains occupied or changed alias cells; no reporting changes were made.`);
        }
      }
    }
  }
}

function sameSheetValue_(left, right) {
  if ((left === '' || left === null || left === undefined) && (right === '' || right === null || right === undefined)) return true;
  if (Object.prototype.toString.call(left) === '[object Date]' && Object.prototype.toString.call(right) === '[object Date]') return left.getTime() === right.getTime();
  return left === right;
}

function ensureCompatibilityViews_(ss) {
  for (const view of compatibilityViews_()) {
    let alias = ss.getSheetByName(view.alias);
    if (!alias) alias = ss.insertSheet(view.alias);
    if (!alias.getRange(1, 1).getFormulas()[0][0]) alias.getRange(1, 1).setFormula(view.formula);
    alias.setFrozenRows(1);
    protectReportingRange_(alias.getRange(1, 1), 'Read-only compatibility view anchor (warning only)');
  }
}

function assertSafeFormulaGrid_(sheet, row, column, expected, label) {
  const range = sheet.getRange(row, column, expected.length, expected[0].length);
  const formulas = range.getFormulas();
  const values = range.getValues();
  for (let r = 0; r < expected.length; r++) {
    for (let c = 0; c < expected[r].length; c++) {
      const formula = formulas[r][c];
      const value = values[r][c];
      if (formula && formula !== expected[r][c]) {
        throw new Error(`${label} contains a non-scaffold formula at row ${row + r}, column ${column + c}; no reporting changes were made.`);
      }
      if (!formula && value !== '' && value !== null && value !== undefined) {
        throw new Error(`${label} contains user content at row ${row + r}, column ${column + c}; no reporting changes were made.`);
      }
    }
  }
}

function assertSafeWeeklyDates_(sheet) {
  const range = sheet.getRange(2, 1, 52, 1);
  const formulas = range.getFormulas();
  if (formulas.some(row => row[0])) {
    throw new Error('Weekly!A2:A53 contains formulas instead of generated date values; no reporting changes were made.');
  }
  const dates = range.getValues().map(row => row[0]);
  if (dates.every(value => value === '' || value === null || value === undefined)) return;
  if (dates.some(value => Object.prototype.toString.call(value) !== '[object Date]' || Number.isNaN(value.getTime()))) {
    throw new Error('Weekly!A2:A53 contains non-scaffold content; no reporting changes were made.');
  }
  const times = dates.map(value => Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const current = new Date();
  const currentMonday = Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() - ((current.getUTCDay() + 6) % 7));
  const week = 7 * 86400000;
  const currentStart = currentMonday - 51 * week;
  const previousStart = currentMonday - 52 * week;
  const isExactWindow = start => times.every((value, index) => value === start + index * week);
  if (!isExactWindow(currentStart) && !isExactWindow(previousStart)) {
    throw new Error('Weekly!A2:A53 is not the generated 52-week Monday sequence; no reporting changes were made.');
  }
}

function assertSafeLiteralGrid_(sheet, row, column, expected, label) {
  const range = sheet.getRange(row, column, expected.length, expected[0].length);
  const values = range.getValues();
  const formulas = range.getFormulas();
  for (let r = 0; r < expected.length; r++) {
    for (let c = 0; c < expected[r].length; c++) {
      const value = values[r][c];
      if (formulas[r][c] || (value !== '' && value !== null && value !== undefined && value !== expected[r][c])) {
        throw new Error(`${label} contains non-scaffold content at row ${row + r}, column ${column + c}; no reporting changes were made.`);
      }
    }
  }
}

function assertSafeDashboard_(sheet) {
  const cards = dashboardCards_();
  const formulas = dashboardMetricFormulas_();
  assertSafeLiteralGrid_(sheet, 2, 1, cards.map(([key]) => [key]), `Dashboard!A2:A${cards.length + 1}`);
  assertSafeLiteralGrid_(sheet, 2, 3, cards.map(([, description]) => [description]), `Dashboard!C2:C${cards.length + 1}`);
  assertSafeFormulaGrid_(sheet, 2, 2, formulas.map(value => [value]), `Dashboard!B2:B${cards.length + 1}`);
  assertSafeFormulaGrid_(sheet, 2, 4, cards.map(() => ['=NOW()']), `Dashboard!D2:D${cards.length + 1}`);
}

function weeklyFormulaRows_(rows) {
  return Array.from({length: rows}, (_, index) => {
    const r = index + 2;
    const sentIdsThisWeek = `FILTER(OutreachHistory!A$2:A,OutreachHistory!A$2:A<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=A${r},OutreachHistory!D$2:D<A${r}+7)`;
    const replyConditions = `MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=A${r},MessageEvents!G$2:G<A${r}+7,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MATCH(MessageEvents!AC$2:AC,${sentIdsThisWeek},0))`;
    const responseConditions = `MessageEvents!A$2:A<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=A${r},MessageEvents!G$2:G<A${r}+7,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MessageEvents!AE$2:AE),MessageEvents!AE$2:AE>=0,REGEXMATCH(MessageEvents!AF$2:AF,"^(official_reply_to_mid|manual_user_verified)$")`;
    const newLeadConditions = `Leads!A$2:A<>"",Leads!N$2:N>=A${r},Leads!N$2:N<A${r}+7`;
    const sentConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=A${r},OutreachHistory!D$2:D<A${r}+7`;
    const inboundConditions = `MessageEvents!A$2:A<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=A${r},MessageEvents!G$2:G<A${r}+7`;
    const qualifiedConditions = `Leads!A$2:A<>"",Leads!F$2:F="qualified",Leads!N$2:N>=A${r},Leads!N$2:N<A${r}+7`;
    const convertedConditions = `Leads!A$2:A<>"",Leads!F$2:F="converted",Leads!N$2:N>=A${r},Leads!N$2:N<A${r}+7`;
    const draftsConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!G$2:G<>"",OutreachHistory!N$2:N>=A${r},OutreachHistory!N$2:N<A${r}+7`;
    const sentDraftConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!G$2:G<>"",OutreachHistory!H$2:H<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!N$2:N>=A${r},OutreachHistory!N$2:N<A${r}+7`;
    return [
      uniqueCountFormula_('Leads!A$2:A', newLeadConditions),
      uniqueCountFormula_('OutreachHistory!A$2:A', sentConditions),
      uniqueCountFormula_('MessageEvents!A$2:A', inboundConditions),
      uniqueCountFormula_('Leads!A$2:A', qualifiedConditions),
      uniqueCountFormula_('Leads!A$2:A', convertedConditions),
      `=IFERROR(${uniqueCountExpression_('MessageEvents!AC$2:AC', replyConditions)}/C${r},)`, `=IFERROR(F${r}/E${r},)`, '=NOW()',
      uniqueCountFormula_('OutreachHistory!A$2:A', draftsConditions),
      uniqueCountFormula_('OutreachHistory!A$2:A', sentDraftConditions),
      `=IFERROR(K${r}/J${r},)`,
      uniqueCountFormula_('MessageEvents!A$2:A', responseConditions),
      uniqueResponseAverageFormula_(responseConditions),
    ];
  });
}

function cohortListFormula_() {
  return '=IFERROR(SORT(UNIQUE(FILTER(Leads!G2:G,Leads!A2:A<>"",Leads!G2:G<>""))),"")';
}

function cohortFormulaRows_(rows) {
  return Array.from({length: rows}, (_, index) => {
    const r = index + 2;
    const cohortLeadIds = `FILTER(Leads!A$2:A,Leads!A$2:A<>"",Leads!G$2:G=C${r})`;
    const sentIdsForCohort = `FILTER(OutreachHistory!A$2:A,OutreachHistory!A$2:A<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=A${r},OutreachHistory!D$2:D<B${r}+1,ISNUMBER(MATCH(OutreachHistory!B$2:B,${cohortLeadIds},0)))`;
    const replyConditions = `MessageEvents!B$2:B<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=A${r},MessageEvents!G$2:G<B${r}+1,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MATCH(MessageEvents!AC$2:AC,${sentIdsForCohort},0)),ISNUMBER(MATCH(MessageEvents!B$2:B,${cohortLeadIds},0))`;
    const responseConditions = `MessageEvents!A$2:A<>"",MessageEvents!B$2:B<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=A${r},MessageEvents!G$2:G<B${r}+1,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MessageEvents!AE$2:AE),MessageEvents!AE$2:AE>=0,REGEXMATCH(MessageEvents!AF$2:AF,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MATCH(MessageEvents!B$2:B,${cohortLeadIds},0))`;
    return [
      `=IF(C${r}="","",EOMONTH(TODAY(),-1)+1)`,
      `=IF(C${r}="","",EOMONTH(TODAY(),0))`,
      `=IF(C${r}="","",${uniqueCountFormula_('Leads!A$2:A', `Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!N$2:N>=A${r},Leads!N$2:N<B${r}+1`).slice(1)})`,
      `=IF(C${r}="","",${uniqueCountFormula_('OutreachHistory!B$2:B', `OutreachHistory!B$2:B<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=A${r},OutreachHistory!D$2:D<B${r}+1,ISNUMBER(MATCH(OutreachHistory!B$2:B,${cohortLeadIds},0))`).slice(1)})`,
      `=IF(C${r}="","",IFERROR(${uniqueCountExpression_('MessageEvents!B$2:B', replyConditions)},0))`,
      `=IF(C${r}="","",${uniqueCountFormula_('Leads!A$2:A', `Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!F$2:F="qualified"`).slice(1)})`,
      `=IF(C${r}="","",${uniqueCountFormula_('Leads!A$2:A', `Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!F$2:F="converted"`).slice(1)})`,
      `=IFERROR(F${r}/E${r},)`, `=IFERROR(H${r}/G${r},)`, `=IF(C${r}="","",NOW())`,
      `=IF(C${r}="","",${uniqueCountFormula_('Leads!A$2:A', `Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!F$2:F<>"",Leads!F$2:F<>"archived",Leads!F$2:F<>"disqualified",ISNUMBER(Leads!J$2:J)`).slice(1)})`,
      `=IF(C${r}="","",IFERROR(AVERAGE(FILTER(Leads!J$2:J,Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!F$2:F<>"",Leads!F$2:F<>"archived",Leads!F$2:F<>"disqualified",ISNUMBER(Leads!J$2:J))),))`,
      ...[[0,1000],[1000,10000],[10000,100000],[100000,null]].map(([min,max]) => {
        const bandCondition = `Leads!J$2:J>=${min}${max === null ? '' : `,Leads!J$2:J<${max}`}`;
        return `=IF(C${r}="","",${uniqueCountFormula_('Leads!A$2:A', `Leads!A$2:A<>"",Leads!G$2:G=C${r},Leads!F$2:F<>"",Leads!F$2:F<>"archived",Leads!F$2:F<>"disqualified",ISNUMBER(Leads!J$2:J),${bandCondition}`).slice(1)})`;
      }),
      `=IF(C${r}="","",${uniqueCountFormula_('OutreachHistory!A$2:A', `OutreachHistory!A$2:A<>"",OutreachHistory!B$2:B<>"",OutreachHistory!G$2:G<>"",OutreachHistory!N$2:N>=A${r},OutreachHistory!N$2:N<B${r}+1,ISNUMBER(MATCH(OutreachHistory!B$2:B,${cohortLeadIds},0))`).slice(1)})`,
      `=IF(C${r}="","",${uniqueCountFormula_('OutreachHistory!A$2:A', `OutreachHistory!A$2:A<>"",OutreachHistory!B$2:B<>"",OutreachHistory!G$2:G<>"",OutreachHistory!H$2:H<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!N$2:N>=A${r},OutreachHistory!N$2:N<B${r}+1,ISNUMBER(MATCH(OutreachHistory!B$2:B,${cohortLeadIds},0))`).slice(1)})`,
      `=IFERROR(S${r}/R${r},)`,
      `=IF(C${r}="","",IFERROR(${uniqueCountExpression_('MessageEvents!A$2:A', responseConditions)},0))`,
      `=IF(C${r}="","",${uniqueResponseAverageFormula_(responseConditions).slice(1)})`,
    ];
  });
}

function uniqueCountExpression_(range, conditions) {
  const filtered = `FILTER(${range},${range}<>"",${conditions})`;
  return `IF(IFERROR(ROWS(${filtered}),0)=0,0,COUNTUNIQUE(${filtered}))`;
}

function uniqueCountFormula_(range, conditions) {
  return `=IFERROR(${uniqueCountExpression_(range, conditions)},0)`;
}

// Aggregate duplicates by provider_event_id first, then average one value per event.
function uniqueResponseAverageFormula_(conditions) {
  const grouped = `QUERY(FILTER({MessageEvents!A$2:A,MessageEvents!AE$2:AE},${conditions}),"select Col1, avg(Col2) group by Col1 label avg(Col2) ''",0)`;
  return `=IFERROR(AVERAGE(INDEX(${grouped},0,2)),)`;
}

function dashboardCards_() {
  return [
    ['active_leads', 'Active leads; excludes disqualified and archived.'],
    ['new_leads_this_week', 'Distinct leads created in the current UTC week.'],
    ['manual_sends_this_week', 'Distinct sent_manual actions; drafts are excluded.'],
    ['inbound_replies_this_week', 'Distinct inbound provider events in the current UTC week.'],
    ['reply_rate_this_week', 'Distinct manual sends with an explicitly linked inbound reply this week divided by manual sends; blank when no sends.'],
    ['qualified_leads', 'Current leads whose status is qualified.'],
    ['converted_leads', 'Current leads whose status is converted.'],
    ['overdue_follow_ups', 'Nonterminal leads with next_follow_up_at before today.'],
    ['average_followers_known_active', 'Average known follower count among active leads; unknown counts are excluded.'],
    ['active_followers_0_999', 'Active leads with a known follower count from 0 through 999.'],
    ['active_followers_1000_9999', 'Active leads with a known follower count from 1,000 through 9,999.'],
    ['active_followers_10000_99999', 'Active leads with a known follower count from 10,000 through 99,999.'],
    ['active_followers_100000_plus', 'Active leads with a known follower count of 100,000 or more.'],
    ['pending_drafts', 'Unsent draft rows awaiting human review; no message is sent automatically.'],
    ['drafts_created_this_week', 'Distinct nonblank drafts created in the current UTC week.'],
    ['drafts_created_this_week_now_sent', 'Drafts created in the current week that are currently marked sent_manual.'],
    ['draft_to_manual_send_rate_this_week_cohort', 'Currently sent drafts divided by drafts created in this week; blank with no drafts.'],
    ['linked_responses_this_week', 'Inbound messages with a validated manual or official exact-message outreach link this week.'],
    ['average_response_time_seconds_this_week', 'Mean response time for linked inbound messages this week; unknown/unlinked messages are excluded.'],
  ];
}

function dashboardMetricFormulas_() {
  const todayStart = 'TODAY()-WEEKDAY(TODAY(),2)+1';
  const sentIdsThisWeek = `FILTER(OutreachHistory!A$2:A,OutreachHistory!A$2:A<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=${todayStart},OutreachHistory!D$2:D<${todayStart}+7)`;
  const replyConditions = `MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=${todayStart},MessageEvents!G$2:G<${todayStart}+7,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MATCH(MessageEvents!AC$2:AC,${sentIdsThisWeek},0))`;
  const responseConditions = `MessageEvents!A$2:A<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=${todayStart},MessageEvents!G$2:G<${todayStart}+7,MessageEvents!AC$2:AC<>"",REGEXMATCH(MessageEvents!AD$2:AD,"^(official_reply_to_mid|manual_user_verified)$"),ISNUMBER(MessageEvents!AE$2:AE),MessageEvents!AE$2:AE>=0,REGEXMATCH(MessageEvents!AF$2:AF,"^(official_reply_to_mid|manual_user_verified)$")`;
  const newLeadConditions = `Leads!A$2:A<>"",Leads!N$2:N>=${todayStart},Leads!N$2:N<${todayStart}+7`;
  const sentConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!D$2:D>=${todayStart},OutreachHistory!D$2:D<${todayStart}+7`;
  const inboundConditions = `MessageEvents!A$2:A<>"",MessageEvents!F$2:F="inbound",MessageEvents!G$2:G>=${todayStart},MessageEvents!G$2:G<${todayStart}+7`;
  const qualifiedConditions = 'Leads!A$2:A<>"",Leads!F$2:F="qualified"';
  const convertedConditions = 'Leads!A$2:A<>"",Leads!F$2:F="converted"';
  const draftsConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!G$2:G<>"",OutreachHistory!N$2:N>=${todayStart},OutreachHistory!N$2:N<${todayStart}+7`;
  const sentDraftConditions = `OutreachHistory!A$2:A<>"",OutreachHistory!G$2:G<>"",OutreachHistory!H$2:H<>"",OutreachHistory!E$2:E="sent_manual",OutreachHistory!N$2:N>=${todayStart},OutreachHistory!N$2:N<${todayStart}+7`;
  return [
    '=COUNTIFS(Leads!A2:A,"<>",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified",Leads!F2:F,"<>")',
    uniqueCountFormula_('Leads!A$2:A', newLeadConditions),
    uniqueCountFormula_('OutreachHistory!A$2:A', sentConditions),
    uniqueCountFormula_('MessageEvents!A$2:A', inboundConditions),
    `=IFERROR(${uniqueCountExpression_('MessageEvents!AC$2:AC', replyConditions)}/B4,)`,
    uniqueCountFormula_('Leads!A$2:A', qualifiedConditions),
    uniqueCountFormula_('Leads!A$2:A', convertedConditions),
    '=COUNTIFS(Leads!A2:A,"<>",Leads!R2:R,"<"&TODAY(),Leads!R2:R,">0",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified")',
    '=IFERROR(AVERAGE(FILTER(Leads!J2:J,Leads!A2:A<>"",Leads!J2:J<>"",Leads!F2:F<>"",Leads!F2:F<>"archived",Leads!F2:F<>"disqualified")),)',
    '=COUNTIFS(Leads!A2:A,"<>",Leads!J2:J,">=0",Leads!J2:J,"<1000",Leads!F2:F,"<>",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified")',
    '=COUNTIFS(Leads!A2:A,"<>",Leads!J2:J,">=1000",Leads!J2:J,"<10000",Leads!F2:F,"<>",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified")',
    '=COUNTIFS(Leads!A2:A,"<>",Leads!J2:J,">=10000",Leads!J2:J,"<100000",Leads!F2:F,"<>",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified")',
    '=COUNTIFS(Leads!A2:A,"<>",Leads!J2:J,">=100000",Leads!F2:F,"<>",Leads!F2:F,"<>archived",Leads!F2:F,"<>disqualified")',
    '=COUNTIFS(OutreachHistory!A2:A,"<>",OutreachHistory!E2:E,"draft_created",OutreachHistory!G2:G,"<>",OutreachHistory!H2:H,"")',
    uniqueCountFormula_('OutreachHistory!A$2:A', draftsConditions),
    uniqueCountFormula_('OutreachHistory!A$2:A', sentDraftConditions),
    '=IFERROR(B17/B16,)',
    uniqueCountFormula_('MessageEvents!A$2:A', responseConditions),
    uniqueResponseAverageFormula_(responseConditions),
  ];
}

function setupWeeklyTab_(sheet) {
  const rows = 52;
  const now = new Date();
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const starts = Array.from({length: rows}, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(date.getUTCDate() - (rows - index - 1) * 7);
    return [date];
  });
  sheet.getRange(2, 1, rows, 1).setValues(starts).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(2, 2, rows, 13).setFormulas(weeklyFormulaRows_(rows));
  sheet.getRange(2, 7, rows, 2).setNumberFormat('0.0%');
  sheet.getRange(2, 9, rows, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.getRange(2, 12, rows, 1).setNumberFormat('0.0%');
  sheet.getRange(2, 14, rows, 1).setNumberFormat('#,##0.0');
  protectReportingRange_(sheet.getRange(2, 1, rows, 1), 'Generated weekly dates (warning only)');
  protectReportingRange_(sheet.getRange(2, 2, rows, 13), 'Generated weekly metrics (warning only)');
}

function setupCohortsTab_(sheet) {
  const rows = 500;
  sheet.getRange('C2').setFormula(cohortListFormula_());
  const formulas = cohortFormulaRows_(rows);
  sheet.getRange(2, 1, rows, 2).setFormulas(formulas.map(row => row.slice(0, 2)));
  sheet.getRange(2, 4, rows, 19).setFormulas(formulas.map(row => row.slice(2)));
  sheet.getRange(2, 1, rows, 2).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(2, 10, rows, 1).setNumberFormat('0.0%');
  sheet.getRange(2, 11, rows, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.getRange(2, 12, rows, 2).setNumberFormat('#,##0.0');
  sheet.getRange(2, 20, rows, 1).setNumberFormat('0.0%');
  sheet.getRange(2, 22, rows, 1).setNumberFormat('#,##0.0');
  protectReportingRange_(sheet.getRange(2, 1, rows, 2), 'Generated cohort period dates (warning only)');
  protectReportingRange_(sheet.getRange(2, 3, rows, 1), 'Generated cohort labels (warning only)');
  protectReportingRange_(sheet.getRange(2, 4, rows, 19), 'Generated cohort metrics (warning only)');
}

function setupDashboardTab_(sheet) {
  const cards = dashboardCards_();
  sheet.getRange(2, 1, cards.length, 4).setValues(cards.map(card => [card[0], '', card[1], '']));
  const formulas = dashboardMetricFormulas_();
  formulas.forEach((formula, index) => sheet.getRange(index + 2, 2).setFormula(formula));
  sheet.getRange(2, 4, cards.length, 1).setFormulas(cards.map(() => ['=NOW()']));
  sheet.getRange(6, 2).setNumberFormat('0.0%');
  sheet.getRange(18, 2).setNumberFormat('0.0%');
  sheet.getRange(10, 2).setNumberFormat('#,##0.0');
  sheet.getRange(20, 2).setNumberFormat('#,##0.0');
  sheet.getRange(2, 4, cards.length, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  protectReportingRange_(sheet.getRange(2, 2, cards.length, 1), 'Generated dashboard metrics (warning only)');
  protectReportingRange_(sheet.getRange(2, 4, cards.length, 1), 'Generated dashboard timestamps (warning only)');
}

function protectReportingRange_(range, description) {
  const sheet = range.getSheet();
  const protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  const existing = protections.find(protection => protection.getDescription() === description);
  const protection = existing || range.protect();
  protection.setRange(range).setDescription(description).setWarningOnly(true);
  range.setBackground('#f3f6fb');
}
