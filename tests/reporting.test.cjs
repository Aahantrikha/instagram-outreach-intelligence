const assert = require('node:assert/strict');
const { weekStart, weekly, responseTimeMetrics, followerDistribution, followUpPerformance, cohorts } = require('../extension/reporting.js');
assert.equal(weekStart('2026-12-06T12:00:00Z'),'2026-11-30');
assert.equal(weekStart('2026-12-07T00:00:00Z'),'2026-12-07');
const leads=[
  {lead_id:'l1',created_at:'2026-12-01T00:00:00Z',status:'qualified',cohort:'c1',follower_count:500},
  {lead_id:'l2',created_at:'2026-12-02T00:00:00Z',status:'converted',cohort:'c1',follower_count:10000},
  {lead_id:'l3',created_at:'2026-12-03T00:00:00Z',status:'contacted',cohort:'c1',follower_count:''},
  {lead_id:'l4',created_at:'2026-12-04T00:00:00Z',status:'archived',cohort:'c1',follower_count:250000},
];
const outreach=[
  {outreach_id:'o1',lead_id:'l1',event_type:'sent_manual',occurred_at:'2026-12-02T00:00:00Z',created_at:'2026-12-02T00:00:00Z',draft_text:'Draft A',sent_text:'Sent A'},
  {outreach_id:'o2',lead_id:'l2',event_type:'sent_manual',occurred_at:'2026-12-03T00:00:00Z',created_at:'2026-12-03T00:00:00Z',draft_text:'',sent_text:'Sent B'},
  {outreach_id:'d1',lead_id:'l1',event_type:'draft_created',occurred_at:'2026-12-02T00:00:00Z',created_at:'2026-12-02T00:00:00Z',draft_text:'Draft B',sent_text:''},
  {outreach_id:'d2',lead_id:'l1',event_type:'draft_created',created_at:'2026-12-02T00:00:00Z',draft_text:'  ',sent_text:''},
];
const messages=[
  {provider_event_id:'m1',lead_id:'l1',direction:'inbound',event_at:'2026-12-03T00:00:00Z',reply_to_message_id:'pm1',original_outreach_id:'o1',linkage_source:'official_reply_to_mid',response_time_seconds:120,response_time_source:'official_reply_to_mid'},
  {provider_event_id:'m1',lead_id:'l1',direction:'inbound',event_at:'2026-12-03T00:00:00Z',reply_to_message_id:'pm1',original_outreach_id:'o1',linkage_source:'official_reply_to_mid',response_time_seconds:120,response_time_source:'official_reply_to_mid'},
  {provider_event_id:'m2',lead_id:'l2',direction:'inbound',event_at:'2026-12-06T23:59:00Z',reply_to_message_id:'pm2',original_outreach_id:'o2',linkage_source:'manual_user_verified',response_time_seconds:180,response_time_source:'manual_user_verified'},
  {provider_event_id:'m4',lead_id:'l2',direction:'inbound',event_at:'2026-12-07T23:59:00Z',reply_to_message_id:'pm2',original_outreach_id:'o2',linkage_source:'manual_user_verified',response_time_seconds:300,response_time_source:'manual_user_verified'},
  {provider_event_id:'m3',lead_id:'l1',direction:'inbound',event_at:'2026-12-04T00:00:00Z',linkage_source:'unknown',response_time_seconds:'',response_time_source:'unknown'},
];
const w=weekly(leads,outreach,messages,'2026-11-30');
assert.equal(w.new_leads,4); assert.equal(w.outreach_sent_manual,2); assert.equal(w.inbound_replies,3); assert.equal(w.reply_rate,1);
assert.equal(w.qualified_leads,1); assert.equal(w.converted_leads,1); assert.equal(w.conversion_rate,1);
assert.equal(w.drafts_created,2); assert.equal(w.drafts_sent_from_weekly_cohort,1); assert.equal(w.draft_to_manual_send_rate,0.5);
assert.equal(w.linked_responses,2); assert.equal(w.average_response_time_seconds,150);
const statusSnapshot=weekly([
  {lead_id:'qualified-in',status:'qualified',created_at:'2026-12-02T00:00:00Z'},
  {lead_id:'converted-in',status:'converted',created_at:'2026-12-03T00:00:00Z'},
  {lead_id:'qualified-out',status:'qualified',created_at:'2026-11-28T00:00:00Z'},
  {lead_id:'converted-out',status:'converted',created_at:'2026-11-28T00:00:00Z'},
],[],[],'2026-11-30');
assert.equal(statusSnapshot.qualified_leads,1,'qualified status snapshot excludes qualified leads created outside the week');
assert.equal(statusSnapshot.converted_leads,1,'converted status snapshot excludes converted leads created outside the week');
const oldStatusOnly=weekly([
  {lead_id:'qualified-out',status:'qualified',created_at:'2026-11-28T00:00:00Z'},
  {lead_id:'converted-out',status:'converted',created_at:'2026-11-28T00:00:00Z'},
],[],[],'2026-11-30');
assert.equal(oldStatusOnly.qualified_leads,0);
assert.equal(oldStatusOnly.converted_leads,0);
const statusSnapshotWeek=weekly([
  {lead_id:'qualified-in',status:'qualified',created_at:'2026-12-02T00:00:00Z'},
  {lead_id:'converted-in',status:'converted',created_at:'2026-12-03T00:00:00Z'},
],[],[],'2026-11-30');
assert.equal(statusSnapshotWeek.qualified_leads,1);
assert.equal(statusSnapshotWeek.converted_leads,1);
assert.deepEqual(responseTimeMetrics([
  {provider_event_id:'dup',linkage_source:'official_reply_to_mid',response_time_source:'official_reply_to_mid',original_outreach_id:'o1',response_time_seconds:120},
  {provider_event_id:'dup',linkage_source:'official_reply_to_mid',response_time_source:'official_reply_to_mid',original_outreach_id:'o1',response_time_seconds:121},
  {provider_event_id:'other',linkage_source:'manual_user_verified',response_time_source:'manual_user_verified',original_outreach_id:'o2',response_time_seconds:180},
  {provider_event_id:'spoofed-source',linkage_source:'future_source',response_time_source:'official_reply_to_mid',original_outreach_id:'o3',response_time_seconds:999},
  {provider_event_id:'missing-link',linkage_source:'official_reply_to_mid',response_time_source:'official_reply_to_mid',original_outreach_id:'',response_time_seconds:999},
]),{linked_responses:2,average_response_time_seconds:150.25});
const distribution=followerDistribution(leads);
assert.deepEqual(distribution,{leads_with_follower_count:2,average_follower_count:5250,follower_0_999:1,follower_1000_9999:0,follower_10000_99999:1,follower_100000_plus:0,follower_count_unknown:1});
const zeroFollowers=followerDistribution([{lead_id:'x',status:'new',follower_count:''}]);
assert.equal(zeroFollowers.average_follower_count,null);
assert.equal(zeroFollowers.follower_count_unknown,1);
const followUps=followUpPerformance(outreach,'2026-11-30');
assert.equal(followUps.drafts_created,2); assert.equal(followUps.drafts_sent,1); assert.equal(followUps.pending_drafts,1); assert.equal(followUps.draft_to_manual_send_rate,0.5);
const c=cohorts(leads,outreach,messages,'2026-12-01','2026-12-07');
assert.equal(c.length,1); assert.equal(c[0].cohort,'c1'); assert.equal(c[0].contacted,2); assert.equal(c[0].replied,2); assert.equal(c[0].leads_added,4);
assert.equal(c[0].average_follower_count,5250); assert.equal(c[0].follower_0_999,1); assert.equal(c[0].follower_10000_99999,1);
assert.equal(c[0].drafts_created_in_period,2); assert.equal(c[0].drafts_sent_from_period_cohort,1); assert.equal(c[0].draft_to_manual_send_rate,0.5);
assert.equal(c[0].linked_responses,3); assert.equal(c[0].average_response_time_seconds,200);
const emptyWeek=weekly([],[],[],'2026-11-30');
assert.deepEqual({new_leads:emptyWeek.new_leads,sends:emptyWeek.outreach_sent_manual,replies:emptyWeek.inbound_replies,
  reply_rate:emptyWeek.reply_rate,conversion_rate:emptyWeek.conversion_rate},
{new_leads:0,sends:0,replies:0,reply_rate:null,conversion_rate:null},'empty source gives zero counts and blank zero-denominator rates');
const missingMessageIds=weekly([],[],[
  {provider_event_id:'',direction:'inbound',event_at:'2026-12-02T00:00:00Z'},
  {provider_event_id:'evt-no-lead',lead_id:'',direction:'inbound',event_at:'2026-12-02T00:00:00Z',
    original_outreach_id:'out-1',linkage_source:'official_reply_to_mid',response_time_source:'official_reply_to_mid',response_time_seconds:15},
],'2026-11-30');
assert.equal(missingMessageIds.inbound_replies,1,'missing provider event IDs are not counted as replies');
assert.equal(missingMessageIds.linked_responses,1,'response events use provider event ID as their stable identity');
assert.deepEqual(cohorts([],[],[{provider_event_id:'evt-no-lead',lead_id:'',direction:'inbound',event_at:'2026-12-02T00:00:00Z'}],
  '2026-12-01','2026-12-07'),[],'messages with missing lead IDs cannot create cohort counts');
const missingIds=[
  {created_at:'2026-12-01T00:00:00Z',status:'qualified',cohort:'c1'},
  {lead_id:'',created_at:'2026-12-02T00:00:00Z',status:'converted',cohort:'c1'},
];
const missingIdWeek=weekly(missingIds,[{event_type:'sent_manual',outreach_id:'',occurred_at:'2026-12-02T00:00:00Z'}],[], '2026-11-30');
assert.deepEqual({new_leads:missingIdWeek.new_leads,sends:missingIdWeek.outreach_sent_manual,qualified:missingIdWeek.qualified_leads,converted:missingIdWeek.converted_leads},
{new_leads:0,sends:0,qualified:0,converted:0},'rows without stable IDs do not count as entities');
assert.deepEqual(cohorts(missingIds,[],[],'2026-12-01','2026-12-07'),[],'cohort metrics omit leads without stable IDs');
assert.throws(()=>weekStart('bad-date'),/Invalid timestamp/);
console.log('PASS reporting calculations: UTC weeks, response times, follow-up funnel, and follower cohorts');
