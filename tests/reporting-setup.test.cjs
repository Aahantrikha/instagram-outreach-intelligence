const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts', 'setup-reporting.gs'), 'utf8');

class Range {
  constructor(sheet, row, col, rows = 1, cols = 1) { Object.assign(this, {sheet, row, col, rows, cols}); }
  getDisplayValues() { return Array.from({length:this.rows},(_,r)=>Array.from({length:this.cols},(_,c)=>String(this.sheet.get(this.row+r,this.col+c) ?? ''))); }
  getValues() { return Array.from({length:this.rows},(_,r)=>Array.from({length:this.cols},(_,c)=>this.sheet.get(this.row+r,this.col+c) ?? '')); }
  getFormulas() { return Array.from({length:this.rows},(_,r)=>Array.from({length:this.cols},(_,c)=>this.sheet.formulas.get(this.sheet.key(this.row+r,this.col+c))||'')); }
  setValues(values) { values.forEach((line,r)=>line.forEach((value,c)=>this.sheet.setValue(this.row+r,this.col+c,value))); return this; }
  setFormulas(values) { values.forEach((line,r)=>line.forEach((value,c)=>this.sheet.setFormula(this.row+r,this.col+c,value))); return this; }
  setFormula(value) { for(let r=0;r<this.rows;r++)for(let c=0;c<this.cols;c++)this.sheet.setFormula(this.row+r,this.col+c,value); return this; }
  clearContent() { for(let r=0;r<this.rows;r++)for(let c=0;c<this.cols;c++)this.sheet.setValue(this.row+r,this.col+c,''); return this; }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  createFilter() { this.sheet.filter = true; return this; }
  getSheet() { return this.sheet; }
  protect() { const p = new Protection(this); this.sheet.protections.push(p); return p; }
}
class Protection {
  constructor(range) { this.range=range; this.description=''; this.warningOnly=false; }
  getDescription() { return this.description; }
  setRange(range) { this.range=range; return this; }
  setDescription(value) { this.description=value; return this; }
  setWarningOnly(value) { this.warningOnly=value; return this; }
}
class Sheet {
  constructor(name,parent) { this.name=name; this.parent=parent; this.cells=new Map(); this.formulas=new Map(); this.protections=[]; this.filter=false; }
  key(r,c) { return `${r}:${c}`; }
  get(r,c) {
    const key=this.key(r,c);
    if (r===1&&c===1) {
      const formula=this.formulas.get(key)||'';
      const match=/^=ARRAYFORMULA\('([^']+)'!A:[A-Z]+\)$/.exec(formula);
      if(match) return this.parent.getSheetByName(match[1])?.get(r,c) ?? '';
    }
    if(this.cells.has(key)) return this.cells.get(key);
    const anchor=this.formulas.get('1:1')||'';
    const match=/^=ARRAYFORMULA\('([^']+)'!A:[A-Z]+\)$/.exec(anchor);
    if(match) return this.parent.getSheetByName(match[1])?.get(r,c) ?? '';
    return undefined;
  }
  set(r,c,value) { this.setValue(r,c,value); }
  setValue(r,c,value) { const key=this.key(r,c); this.formulas.delete(key); this.cells.set(key,value); }
  setFormula(r,c,formula) { const key=this.key(r,c); this.formulas.set(key,formula); this.cells.set(key,formula); }
  getRange(r,c,rows=1,cols=1) {
    if (typeof r === 'string') {
      const match=/^([A-Z]+)(\d+)$/.exec(r);
      if(!match) throw new Error(`unsupported A1 range ${r}`);
      c=match[1].split('').reduce((value,char)=>value*26+char.charCodeAt(0)-64,0);
      r=Number(match[2]);
    }
    return new Range(this,r,c,rows,cols);
  }
  getLastRow() { let last=0; for(const [key,value] of this.cells){if(value!==''&&value!==null&&value!==undefined)last=Math.max(last,Number(key.split(':')[0]));} return last; }
  getLastColumn() { let last=0; for(const [key,value] of this.cells){if(value!==''&&value!==null&&value!==undefined)last=Math.max(last,Number(key.split(':')[1]));} return last; }
  getFilter() { return this.filter ? {} : null; }
  getProtections() { return this.protections; }
  setFrozenRows() {}
}
class Spreadsheet {
  constructor() { this.sheets=new Map(); this.timezone='Etc/UTC'; }
  getSheetByName(name) { return this.sheets.get(name)||null; }
  insertSheet(name) { const sheet=new Sheet(name,this); this.sheets.set(name,sheet); return sheet; }
  getSpreadsheetTimeZone() { return this.timezone; }
}
function runSetup(ss) { return vm.runInNewContext(`${source}\nsetupOutreachReporting();`, {SpreadsheetApp:{getActiveSpreadsheet:()=>ss,ProtectionType:{RANGE:'RANGE'}}}); }
function runWeeklyPreflight(sheet) { return vm.runInNewContext(`${source}\nassertSafeWeeklyDates_(sheet);`, {sheet}); }
const ss = new Spreadsheet();
runSetup(ss);
const nonUtc = new Spreadsheet(); nonUtc.timezone='Asia/Kolkata';
assert.throws(() => runSetup(nonUtc),/Etc\/UTC.*no reporting changes were made/);
assert.equal(nonUtc.sheets.size,0,'timezone preflight fails before creating reporting tabs');

const expected = {
  Leads:'lead_id,username,profile_url,display_name,bio,status,cohort,source,notes,follower_count,following_count,metrics_source,metrics_observed_at,created_at,updated_at,last_contacted_at,last_replied_at,next_follow_up_at,instagram_account_id,post_count,follower_source,follower_observed_at,following_source,following_observed_at,post_source,post_observed_at,bio_source,bio_observed_at,display_name_source,display_name_observed_at,instagram_account_id_source,instagram_account_id_observed_at,account_type,account_type_source,account_type_observed_at,is_verified,verified_source,verified_observed_at,follower_following_ratio,ratio_source,ratio_observed_at',
  OutreachHistory:'outreach_id,lead_id,username,occurred_at,event_type,channel,draft_text,sent_text,approval_at,approval_by,outcome,source,notes,created_at,contact_key,provider_message_id,account_id,platform_user_id',
  MessageEvents:'provider_event_id,lead_id,username,conversation_id,provider_message_id,direction,event_at,received_at,message_text,message_type,classification,classification_confidence,classification_source,classification_reviewed,follow_up_draft_id,processing_status,error_code,platform_user_id,account_id,triage_schema_version,intent,sentiment,summary,follow_up_needed,suggested_follow_up_date,priority,suggested_reply,reply_to_message_id,original_outreach_id,linkage_source,response_time_seconds,response_time_source',
  MessageReceipts:'receipt_event_id,account_id,sender_id,recipient_id,event_at,received_at,read_payload_json',
  MetricHistory:'metric_observation_id,lead_id,username,observed_at,metric_name,metric_value,source,source_reference,verified_by,created_at',
  IdentityMap:'platform_user_id,lead_id,username,account_id,mapped_at,mapped_by,source,notes',
  UsernameHistory:'username_change_id,lead_id,previous_username,current_username,changed_at,source,confirmed_by,created_at',
  Weekly:'week_start,new_leads,outreach_sent_manual,inbound_replies,qualified_leads,converted_leads,reply_rate,conversion_rate,computed_at,drafts_created,drafts_sent_from_weekly_cohort,draft_to_manual_send_rate,linked_responses,average_response_time_seconds',
  Cohorts:'period_start,period_end,cohort,leads_added,contacted,replied,qualified,converted,reply_rate,conversion_rate,computed_at,leads_with_follower_count,average_follower_count,follower_0_999,follower_1000_9999,follower_10000_99999,follower_100000_plus,drafts_created_in_period,drafts_sent_from_period_cohort,draft_to_manual_send_rate,linked_responses,average_response_time_seconds',
  Dashboard:'metric,value,definition,computed_at',
  Configuration:'setting_key,setting_value_non_secret,description,updated_at',
  'Error Log':'error_id,occurred_at,workflow_name,node_name,execution_id,error_code,retryable,resolution_status'
};
assert.equal(ss.sheets.size,17);
for(const [name,headers] of Object.entries(expected)) {
  const sheet=ss.getSheetByName(name);
  assert.ok(sheet,`${name} tab exists`);
  assert.equal(sheet.getRange(1,1,1,headers.split(',').length).getDisplayValues()[0].join(','),headers,`${name} header matches schema`);
  const csv=fs.readFileSync(path.join(root,'docs',`${name}.csv`),'utf8').split(/\r?\n/)[0];
  assert.equal(csv,headers,`${name} header matches canonical CSV`);
}
const weekly=ss.getSheetByName('Weekly');
assert.ok(Number.isFinite(new Date(weekly.get(2,1)).getTime()));
assert.match(weekly.get(2,3),/sent_manual/);
assert.doesNotMatch(weekly.get(2,3),/draft_created/);
assert.match(weekly.get(2,4),/inbound/);
assert.match(weekly.get(2,5),/qualified.*Leads!N\$2:N>=A2/);
assert.match(weekly.get(2,6),/converted.*Leads!N\$2:N>=A2/);
const assertIdGuard=(formula,range,label)=>assert.ok(formula.includes(`${range}<>""`),`${label} excludes blank ${range} identities`);
const assertEmptyUniqueGuard=(formula,label)=>{
  assert.match(formula,/IF\(IFERROR\(ROWS\(FILTER\(/,`${label} safely checks the filtered row count before COUNTUNIQUE`);
  assert.match(formula,/\),0\)=0,0,COUNTUNIQUE\(FILTER\(/,`${label} returns zero for an empty filtered result without leaking an error`);
};
for (const column of [2,5,6]) assertIdGuard(weekly.get(2,column),'Leads!A$2:A',`Weekly column ${column}`);
for (const column of [3,10,11]) assertIdGuard(weekly.get(2,column),'OutreachHistory!A$2:A',`Weekly column ${column}`);
assertIdGuard(weekly.get(2,4),'MessageEvents!A$2:A','Weekly inbound replies');
assertIdGuard(weekly.get(2,7),'MessageEvents!AC$2:AC','Weekly reply rate');
assert.match(weekly.get(2,14),/MessageEvents!A\$2:A<>""/,'weekly response average requires a provider event ID');
for (const column of [2,3,4,5,6,7,10,11,13]) assertEmptyUniqueGuard(weekly.get(2,column),`Weekly column ${column}`);
assert.match(weekly.get(2,7),/MessageEvents!AC/);
assert.match(weekly.get(2,7),/MessageEvents!AC\$2:AC<>""/);
assert.match(weekly.get(2,7),/REGEXMATCH\(MessageEvents!AD\$2:AD,"\^\(official_reply_to_mid\|manual_user_verified\)\$"\)/);
assert.doesNotMatch(weekly.get(2,7),/D2\/C2/,'reply rate must not count unlinked inbound events');
assert.match(weekly.get(2,12),/K2\/J2/);
assert.match(weekly.get(2,13),/MessageEvents!AC\$2:AC<>""/);
assert.match(weekly.get(2,13),/REGEXMATCH\(MessageEvents!AD\$2:AD/);
assert.match(weekly.get(2,13),/REGEXMATCH\(MessageEvents!AF\$2:AF/);
assert.match(weekly.get(2,13),/\^\(official_reply_to_mid\|manual_user_verified\)\$/);
assert.match(weekly.get(2,13),/MessageEvents!A\$2:A<>""/);
assert.match(weekly.get(2,14),/QUERY\(FILTER\(\{MessageEvents!A\$2:A,MessageEvents!AE\$2:AE\}/);
assert.match(weekly.get(2,14),/group by Col1/);
assert.match(weekly.get(2,14),/MessageEvents!AE\$2:AE>=0/);
assert.equal(weekly.get(53,9),'=NOW()');
const cohorts=ss.getSheetByName('Cohorts');
assert.match(cohorts.get(2,3),/UNIQUE\(FILTER\(Leads!G/);
assert.match(cohorts.get(2,3),/Leads!A2:A<>""/,'cohort list excludes rows without a lead ID');
assertIdGuard(cohorts.get(2,4),'Leads!A$2:A','Cohort leads added');
assertIdGuard(cohorts.get(2,5),'OutreachHistory!B$2:B','Cohort contacted');
assertIdGuard(cohorts.get(2,6),'MessageEvents!B$2:B','Cohort replied');
for (const column of [7,8,12,13,14,15,16,17]) assertIdGuard(cohorts.get(2,column),'Leads!A$2:A',`Cohorts column ${column}`);
for (const column of [18,19]) assertIdGuard(cohorts.get(2,column),'OutreachHistory!A$2:A',`Cohorts column ${column}`);
assertIdGuard(cohorts.get(2,21),'MessageEvents!A$2:A','Cohort linked responses');
assertIdGuard(cohorts.get(2,22),'MessageEvents!A$2:A','Cohort response average provider events');
assertIdGuard(cohorts.get(2,22),'MessageEvents!B$2:B','Cohort response average lead identities');
for (const column of [4,5,6,7,8,12,14,15,16,17,18,19,21]) assertEmptyUniqueGuard(cohorts.get(2,column),`Cohorts column ${column}`);
assert.match(cohorts.get(2,5),/sent_manual/);
assert.match(cohorts.get(2,6),/MessageEvents!AC/);
assert.match(cohorts.get(2,6),/MessageEvents!AC\$2:AC<>""/);
assert.match(cohorts.get(2,6),/REGEXMATCH\(MessageEvents!AD\$2:AD/);
assert.match(cohorts.get(2,6),/\^\(official_reply_to_mid\|manual_user_verified\)\$/);
assert.match(cohorts.get(2,10),/H2\/G2/);
assert.match(cohorts.get(2,12),/ISNUMBER\(Leads!J/);
assert.match(cohorts.get(2,20),/S2\/R2/);
assert.match(cohorts.get(2,21),/MessageEvents!AC\$2:AC<>""/);
assert.match(cohorts.get(2,21),/REGEXMATCH\(MessageEvents!AF\$2:AF/);
assert.match(cohorts.get(2,21),/MessageEvents!A\$2:A<>""/);
assert.match(cohorts.get(2,21),/\^\(official_reply_to_mid\|manual_user_verified\)\$/);
assert.match(cohorts.get(2,22),/QUERY\(FILTER\(\{MessageEvents!A\$2:A,MessageEvents!AE\$2:AE\}/);
assert.match(cohorts.get(2,22),/group by Col1/);
const dashboard=ss.getSheetByName('Dashboard');
assert.equal(dashboard.get(2,1),'active_leads');
assert.match(dashboard.get(2,2),/Leads!A2:A,"<>"/,'active leads requires a stable lead ID');
assert.equal(dashboard.get(4,1),'manual_sends_this_week');
assert.match(dashboard.get(4,2),/sent_manual/);
for (const row of [3,7,8]) assertIdGuard(dashboard.get(row,2),'Leads!A$2:A',`Dashboard row ${row}`);
assert.match(dashboard.get(9,2),/Leads!A2:A,"<>"/,'overdue count requires a stable lead ID');
assert.match(dashboard.get(10,2),/Leads!A2:A<>""/,'dashboard follower average requires a stable lead ID');
for (const row of [11,12,13,14]) assert.match(dashboard.get(row,2),/Leads!A2:A,"<>"/,`Dashboard row ${row} requires a stable lead ID`);
for (const row of [4,16,17]) assertIdGuard(dashboard.get(row,2),'OutreachHistory!A$2:A',`Dashboard row ${row}`);
assert.match(dashboard.get(15,2),/OutreachHistory!A2:A,"<>"/,'pending drafts require a stable outreach ID');
assertIdGuard(dashboard.get(5,2),'MessageEvents!A$2:A','Dashboard weekly inbound replies');
assertIdGuard(dashboard.get(6,2),'MessageEvents!AC$2:AC','Dashboard weekly reply rate');
assertIdGuard(dashboard.get(19,2),'MessageEvents!A$2:A','Dashboard linked responses');
assert.match(dashboard.get(20,2),/MessageEvents!A\$2:A<>""/,'dashboard response average requires provider event ID');
for (const row of [3,4,5,6,7,8,16,17,19]) assertEmptyUniqueGuard(dashboard.get(row,2),`Dashboard row ${row}`);
assert.equal(dashboard.get(6,1),'reply_rate_this_week');
assert.match(dashboard.get(6,2),/MessageEvents!AC\$2:AC<>""/);
assert.match(dashboard.get(6,2),/REGEXMATCH\(MessageEvents!AD\$2:AD/);
assert.match(dashboard.get(9,2),/Leads!R/);
assert.equal(dashboard.get(10,1),'average_followers_known_active');
assert.equal(dashboard.get(15,1),'pending_drafts');
assert.equal(dashboard.get(18,1),'draft_to_manual_send_rate_this_week_cohort');
assert.equal(dashboard.get(19,1),'linked_responses_this_week');
assert.equal(dashboard.get(20,1),'average_response_time_seconds_this_week');
assert.match(dashboard.get(19,2),/REGEXMATCH\(MessageEvents!AD\$2:AD/);
assert.match(dashboard.get(19,2),/REGEXMATCH\(MessageEvents!AF\$2:AF/);
assert.match(dashboard.get(20,2),/group by Col1/);
assert.ok(ss.sheets.get('Weekly').protections.every(p=>p.warningOnly));
assert.equal(ss.sheets.get('Weekly').protections.length,2);
assert.equal(ss.sheets.get('Cohorts').protections.length,3);
assert.equal(ss.sheets.get('Dashboard').protections.length,2);

vm.runInNewContext(`${source}\nsetupOutreachReporting();`, {SpreadsheetApp:{getActiveSpreadsheet:()=>ss,ProtectionType:{RANGE:'RANGE'}}});
assert.equal(ss.sheets.size,17,'rerun does not create duplicate canonical or alias tabs');
assert.equal(ss.sheets.get('Weekly').protections.length,2,'rerun reuses weekly protections');
assert.equal(ss.sheets.get('Cohorts').protections.length,3,'rerun reuses cohort protections');
assert.equal(ss.sheets.get('Dashboard').protections.length,2,'rerun reuses dashboard protections');
assert.equal(ss.sheets.get('Leads').getLastRow(),1,'initializer adds no sample lead rows');
const aliasMap = {
  'Master Leads':['Leads',"=ARRAYFORMULA('Leads'!A:AO)"],
  'Message History':['MessageEvents',"=ARRAYFORMULA('MessageEvents'!A:AF)"],
  'Profile History':['MetricHistory',"=ARRAYFORMULA('MetricHistory'!A:J)"],
  'Weekly Tracker':['Weekly',"=ARRAYFORMULA('Weekly'!A:N)"],
  'Follow-ups':['OutreachHistory',"=ARRAYFORMULA('OutreachHistory'!A:R)"],
};
for (const [alias,[canonical,formula]] of Object.entries(aliasMap)) {
  const view=ss.getSheetByName(alias);
  assert.ok(view,`${alias} required compatibility tab exists`);
  assert.equal(view.formulas.get('1:1'),formula,`${alias} reads from ${canonical}`);
  assert.equal(view.get(1,1),ss.getSheetByName(canonical).get(1,1),`${alias} mirrors canonical header`);
}
const mondayUtc = () => {
  const date = new Date();
  const midnight = Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
  return midnight - ((date.getUTCDay()+6)%7)*86400000;
};
const currentMonday = mondayUtc();
const weekMs = 7*86400000;
const weeklyDates = (endingMonday, sheet) => {
  const dates = Array.from({length:52},(_,index)=>[new Date(endingMonday-(51-index)*weekMs)]);
  sheet.getRange(2,1,52,1).setValues(dates);
};
assert.doesNotThrow(() => runWeeklyPreflight(weekly),'the current generated 52-week window is accepted');
const previousWindow = new Spreadsheet(); runSetup(previousWindow);
const previousSheet = previousWindow.getSheetByName('Weekly');
weeklyDates(currentMonday-weekMs,previousSheet);
assert.doesNotThrow(() => runWeeklyPreflight(previousSheet),'the immediately previous generated window is accepted');
runSetup(previousWindow);
assert.equal(previousSheet.get(53,1).getTime(),currentMonday,'previous-window rerun refreshes only known scaffold dates');
const oldWindow = new Spreadsheet(); runSetup(oldWindow);
const oldSheet = oldWindow.getSheetByName('Weekly');
weeklyDates(currentMonday-2*weekMs,oldSheet);
const oldSnapshot = [...oldSheet.cells.entries()];
assert.throws(() => runWeeklyPreflight(oldSheet),/not the generated 52-week Monday sequence/,'older window is rejected');
assert.deepEqual([...oldSheet.cells.entries()],oldSnapshot,'rejected old window is untouched');
const customWindow = new Spreadsheet(); runSetup(customWindow);
const customSheet = customWindow.getSheetByName('Weekly');
weeklyDates(currentMonday,customSheet);
customSheet.set(12,1,'custom historical period');
const customSnapshot = [...customSheet.cells.entries()];
assert.throws(() => runWeeklyPreflight(customSheet),/non-scaffold content/,'custom range is rejected');
assert.deepEqual([...customSheet.cells.entries()],customSnapshot,'rejected custom range is untouched');
const formulaDate = new Spreadsheet(); runSetup(formulaDate);
const formulaSheet = formulaDate.getSheetByName('Weekly');
const evaluatedDate = new Date(currentMonday-51*weekMs);
formulaSheet.set(2,1,evaluatedDate);
formulaSheet.formulas.set('2:1','=DATE(2026,1,5)');
const formulaSnapshot = [...formulaSheet.cells.entries()];
const formulaMetadata = [...formulaSheet.formulas.entries()];
assert.throws(() => runWeeklyPreflight(formulaSheet),/contains formulas instead of generated date values/,'formula-generated date is rejected even when its value matches the scaffold');
assert.deepEqual([...formulaSheet.cells.entries()],formulaSnapshot,'formula-derived date value remains untouched');
assert.deepEqual([...formulaSheet.formulas.entries()],formulaMetadata,'formula metadata remains untouched');
for (const [tab,row,column,userValue] of [
  ['Weekly',2,2,'user weekly override'],
  ['Cohorts',2,4,'user cohort override'],
  ['Dashboard',2,2,'user dashboard override'],
]) {
  const isolated = new Spreadsheet();
  runSetup(isolated);
  const sheet = isolated.getSheetByName(tab);
  sheet.set(row,column,userValue);
  const before = [...sheet.cells.entries()];
  assert.throws(() => runSetup(isolated), new RegExp(`${tab}.*non-scaffold content|${tab}.*user content`), `${tab} custom content must fail closed`);
  assert.equal(sheet.get(row,column),userValue,`${tab} content remains untouched`);
  assert.deepEqual([...sheet.cells.entries()],before,`${tab} setup failure writes nothing`);
}
for (const [alias] of Object.entries(aliasMap)) {
  const isolated=new Spreadsheet(); runSetup(isolated);
  const view=isolated.getSheetByName(alias);
  view.set(2,1,'user-owned alias value');
  const before=[...view.cells.entries()];
  assert.throws(()=>runSetup(isolated),new RegExp(`${alias}.*occupied or changed alias cells`),`${alias} custom alias cells fail closed`);
  assert.deepEqual([...view.cells.entries()],before,`${alias} custom data stays untouched`);
}
assert.doesNotMatch(source,/\.clearContent\(/,'initializer never clears reporting ranges');
console.log('PASS Sheets reporting initializer: idempotent exact scaffold and fail-closed preservation checks');

