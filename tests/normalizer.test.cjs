const fs = require('fs');
const vm = require('vm');
const path = require('node:path');
const workflow = JSON.parse(fs.readFileSync(path.join(__dirname,'..','workflows','lead-intake.json'),'utf8'));
const code = workflow.nodes.find(n => n.name === 'Normalize Lead').parameters.jsCode;
function run(body) { return vm.runInNewContext('(function(){'+code+'})()', {$json:{body}}).json; }
function rejects(body, pattern) { try { run(body); throw new Error('expected rejection'); } catch (e) { if (e.message === 'expected rejection' || !pattern.test(e.message)) throw e; } }
const lead = run({username:'@Example.User',displayName:'=HYPERLINK("x")',notes:'hello',followers:'100',following:0,capturedAt:'2026-01-02T03:04:05Z'});
if (lead.username !== 'example.user' || lead.follower_count !== 100 || lead.following_count !== 0) throw new Error('normalization failed');
if (!lead.display_name.startsWith("'=")) throw new Error('formula escape failed');
if (lead.metrics_observed_at !== '2026-01-02T03:04:05.000Z') throw new Error('timestamp failed');
rejects({username:'bad name'}, /Invalid Instagram username/);
rejects({username:'valid',followers:-1}, /whole numbers/);
if (run({username:'valid',followers:999999999999999}).follower_count !== 999999999999999) throw new Error('maximum Sheets-safe count rejected');
rejects({username:'valid',followers:1000000000000000}, /999,999,999,999,999/);
rejects({username:'valid',followers:9007199254740992}, /999,999,999,999,999/);
for (const value of [true, ' ', '\n', '12\n', {}, '1.0', '1e3', 1.5]) rejects({username:'valid',followers:value}, /whole numbers/);
const unknownMetrics = run({username:'valid',followers:null,following:''});
if (unknownMetrics.follower_count !== '') throw new Error('null follower count must stay unknown');
if (unknownMetrics.following_count !== '') throw new Error('empty following count must stay unknown');
if (unknownMetrics.metrics_observed_at !== '') throw new Error('unknown metrics must not receive an observation timestamp');
const unknownWithTimestamp = run({username:'valid',followers:null,following:'',capturedAt:'2026-01-02T03:04:05Z'});
if (unknownWithTimestamp.metrics_observed_at !== '') throw new Error('unknown metrics must ignore an unrelated capture timestamp');
const zeroMetrics = run({username:'valid',followers:0,following:0});
if (zeroMetrics.follower_count !== 0 || zeroMetrics.following_count !== 0) throw new Error('zero counts must remain known');
if (!zeroMetrics.metrics_observed_at) throw new Error('known zero metrics must receive an observation timestamp');
rejects({username:'valid',followers:1,capturedAt:'2026-01-01'}, /ISO-8601 with timezone/);
rejects({username:'valid',followers:1,capturedAt:'2026-13-40T08:00:00Z'}, /real calendar date/);
rejects({username:'valid',followers:1,capturedAt:'2026-02-30T08:00:00Z'}, /real calendar date/);
rejects({username:'new',previousUsername:'old',usernameChangeConfirmed:true,bio:'profile',profileCapturedAt:'2026-02-30T08:00:00Z'}, /real calendar date/);
const leapYear = run({username:'new',previousUsername:'old',usernameChangeConfirmed:true,bio:'profile',followers:7,capturedAt:'2024-02-29T08:00:00Z',profileCapturedAt:'2024-02-29T07:00:00Z'});
if (leapYear.follower_observed_at !== '2024-02-29T08:00:00.000Z' || leapYear.username_change_at !== '2024-02-29T07:00:00.000Z') throw new Error('valid leap-year timestamps were rejected or changed incorrectly');
rejects({username:'valid',notes:'x'.repeat(2001)}, /Field too long/);
console.log('PASS 27 workflow normalizer assertions');

