const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {verifySignature,extractMessageEvents,extractMetaEvents} = require('../backend/meta-webhook.js');
const raw=Buffer.from('{"object":"instagram","entry":[]}'); const secret='test-secret';
const sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
assert.equal(verifySignature(raw,sig,secret),true);
assert.equal(verifySignature(Buffer.from(raw.toString()+' '),sig,secret),false);
assert.equal(verifySignature(raw,'sha256=bad',secret),false);
assert.equal(verifySignature(raw,sig,''),false);
const payload={object:'instagram',entry:[{id:'business',messaging:[{sender:{id:'lead123'},recipient:{id:'business'},timestamp:1796551200000,message:{mid:'mid-1',text:'Interested'}}]},{id:'business',changes:[{field:'messages',value:{sender:{id:'lead456'},recipient:{id:'business'},timestamp:1796551200000,message:{mid:'mid-2',text:'Please stop'}}}]}]};
const rows=extractMessageEvents(payload,'2026-12-06T12:00:00.000Z');
assert.equal(rows.length,2); assert.equal(rows[0].direction,'inbound'); assert.equal(rows[0].provider_event_id,'mid-1');
assert.equal(rows[0].username,''); assert.equal(rows[0].platform_user_id,'lead123'); assert.equal(rows[1].message_text,'Please stop');
assert.equal(rows[0].account_id,'business');
assert.equal(rows[0].classification,'positive'); assert.equal(rows[1].classification,'opt_out'); assert.equal(rows[1].classification_reviewed,false);
assert.equal(extractMessageEvents({object:'page',entry:[]}).length,0);
assert.equal(extractMessageEvents({object:'instagram',entry:[{id:'x',messaging:[{sender:{id:'x'},recipient:{id:'y'},message:{text:'no id'}}]}]}).length,0);
assert.equal(extractMessageEvents({object:'instagram',entry:[null,{id:'x',messaging:[null,{sender:{id:'x'},recipient:{id:'y'},timestamp:1e100,message:{mid:'bad-date'}}]}]}).length,1);
assert.equal(extractMessageEvents({object:'instagram',entry:[{messaging:[{sender:{id:'u'},recipient:{id:'b'},message:{mid:'missing-account'}}]}]}).length,0);
assert.equal(extractMessageEvents({object:'instagram',entry:[{id:'x',messaging:[{sender:{id:'x'},recipient:{id:'y'},timestamp:1e100,message:{mid:'bad-date'}}]}]})[0].event_at,'');
const injected=extractMessageEvents({object:'instagram',entry:[{id:'biz',messaging:[{sender:{id:'u'},recipient:{id:'biz'},timestamp:1796551200000,message:{mid:'formula',text:'=IMPORTXML("x")'}}]}]})[0];
assert.equal(injected.message_text,"'=IMPORTXML(\"x\")");
const replyLinked=extractMessageEvents({object:'instagram',entry:[{id:'reply-business',messaging:[{
  sender:{id:'reply-person'},recipient:{id:'reply-business'},timestamp:1796551200000,
  message:{mid:'reply-inbound',text:'Thanks, I am interested.',reply_to:{mid:'exact-outbound-mid'}},
}]}]})[0];
assert.equal(replyLinked.reply_to_message_id,'exact-outbound-mid','preserve Meta reply_to.mid without inferring a CRM outreach link');
assert.equal(replyLinked.original_outreach_id,'');assert.equal(replyLinked.linkage_source,'unknown');assert.equal(replyLinked.response_time_seconds,'');
const invalidReplyRefs=extractMessageEvents({object:'instagram',entry:[{id:'reply-business',messaging:[
  {sender:{id:'reply-person'},recipient:{id:'reply-business'},timestamp:1,message:{mid:'reply-invalid-type',reply_to:{mid:123}}},
  {sender:{id:'reply-person'},recipient:{id:'reply-business'},timestamp:2,message:{mid:'reply-invalid-length',reply_to:{mid:'x'.repeat(251)}}},
]}]});
assert.equal(invalidReplyRefs[0].reply_to_message_id,'');assert.equal(invalidReplyRefs[1].reply_to_message_id,'');
const seen={object:'instagram',entry:[
  {id:'business-1',messaging:[{sender:{id:'business-1'},recipient:{id:'person-1'},timestamp:1796551200000,read:{watermark:1796551200000}}]},
  {id:'business-1',changes:[{field:'messaging_seen',value:{sender:{id:'business-1'},recipient:{id:'person-1'},timestamp:1796551200000,read:{watermark:1796551200000}}}]},
  {id:'business-2',messaging:[{sender:{id:'business-2'},recipient:{id:'person-1'},timestamp:1796551200000,read:{watermark:1796551200000}}]}
]};
const receipts=extractMetaEvents(seen,'2026-12-06T12:00:00.000Z').filter(e=>e.event_kind==='read_receipt');
assert.equal(receipts.length,2,'duplicate representations of the same receipt dedupe; another account remains distinct');
assert.match(receipts[0].receipt_event_id,/^seen-[a-f0-9]{64}$/);
assert.equal(receipts[0].account_id,'business-1');assert.equal(receipts[0].sender_id,'business-1');assert.equal(receipts[0].recipient_id,'person-1');
assert.equal(receipts[0].event_at,new Date(1796551200000).toISOString());assert.equal(receipts[0].received_at,'2026-12-06T12:00:00.000Z');
assert.deepEqual(JSON.parse(receipts[0].read_payload_json),{watermark:1796551200000});
assert.notEqual(receipts[0].receipt_event_id,receipts[1].receipt_event_id,'receipt identity includes account scope');
assert.equal(extractMessageEvents(seen).length,0,'receipts are not returned as message events');
const malformedSeen={object:'instagram',entry:[{id:'biz',messaging:[
  {sender:{id:'biz'},recipient:{id:'p'},timestamp:10},
  {sender:{},recipient:{id:'p'},timestamp:10,read:{watermark:10}},
  {sender:{id:'biz'},recipient:{id:'p'},timestamp:'bad',read:{watermark:10}},
  {sender:{id:'biz'},recipient:{id:'p'},timestamp:10,read:'invalid'},
  {sender:{id:'biz'},recipient:{id:'p'},timestamp:9007199254740000,read:{watermark:10}},
  {sender:{id:'biz'},recipient:{id:'p'},timestamp:10,read:{payload:'x'.repeat(10001)}}
]}]};
assert.equal(extractMetaEvents(malformedSeen).length,0,'malformed receipts are dropped');
assert.equal(extractMetaEvents({object:'instagram',entry:[{id:'biz',messaging:[{sender:{id:'biz'},recipient:{id:'p'},timestamp:1,read:{watermark:1}}]}]}).length,1,'valid receipt accepted');
const explicitSelf=extractMessageEvents({object:'instagram',entry:[{id:'biz',messaging:[
  {sender:{id:'person'},recipient:{id:'biz'},timestamp:1796551200000,message:{mid:'self-true',text:'outgoing fixture',is_self:true}},
  {sender:{id:'person'},recipient:{id:'biz'},timestamp:1796551200001,message:{mid:'self-false',text:'incoming fixture',is_self:false}},
]}]});
assert.equal(explicitSelf[0].direction,'outbound','explicit Meta is_self=true determines direction');
assert.equal(explicitSelf[1].direction,'inbound','explicit Meta is_self=false determines direction');
const fallbackSelf=extractMessageEvents({object:'instagram',entry:[{id:'biz',messaging:[{sender:{id:'biz'},recipient:{id:'person'},timestamp:1796551200002,message:{mid:'self-fallback',text:'fallback fixture'}}]}]})[0];
assert.equal(fallbackSelf.direction,'outbound','sender/account identity is used when is_self is absent');
console.log('PASS 32 Meta webhook signature/event assertions');
