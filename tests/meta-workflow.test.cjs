const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const w=JSON.parse(fs.readFileSync(path.join(__dirname,'..','workflows','meta-message-events.json'),'utf8'));
const node=n=>w.nodes.find(x=>x.name===n);
const edge=n=>(w.connections[n]?.main||[]).flat().map(x=>x.node);
assert.equal(node('Meta Message Intake').parameters.authentication,'headerAuth');
assert.equal(node('Meta Message Intake').parameters.responseMode,'responseNode');
assert.equal(node('Meta Message Intake').parameters.path,'meta/message-events');
assert.equal(node('Upsert Message Events').parameters.operation,'appendOrUpdate');
assert.deepEqual(node('Upsert Message Events').parameters.columns.matchingColumns,['provider_event_id']);
assert.equal(node('Find Authorized Identity').parameters.sheetName.value,'IdentityMap');
assert.equal(node('Find Authorized Identity').parameters.combineFilters,'AND');
assert.equal(node('Find Authorized Identity').parameters.filtersUI.values.length,2);
assert.deepEqual(edge('Attach Lead Identity'),['Find Exact Original Outreach']);
assert.deepEqual(edge('Find Exact Original Outreach'),['Attach Original Outreach Link']);
assert.deepEqual(edge('Attach Original Outreach Link'),['Find Existing Message']);
assert.equal(node('Find Exact Original Outreach').parameters.sheetName.value,'OutreachHistory');
assert.equal(node('Find Exact Original Outreach').parameters.combineFilters,'AND');
assert.equal(node('Find Exact Original Outreach').parameters.filtersUI.values.length,6);
assert.equal(node('Find Exact Original Outreach').parameters.options.returnFirstMatch,true);
assert.equal(node('Attach Original Outreach Link').parameters.jsCode,fs.readFileSync(path.join(__dirname,'..','workflows','meta-message-events-link-outreach.js'),'utf8').trimEnd());
assert.deepEqual(edge('Upsert Message Events'),['Build Follow-up Draft']);
assert.deepEqual(edge('Build Follow-up Draft'),['Needs Follow-up Draft']);
assert.deepEqual(edge('Needs Follow-up Draft'),['Find Lead Profile For Draft','Find Existing Suppression Record']);
assert.deepEqual(edge('Find Lead Profile For Draft'),['Find Contact Message History For Draft']);
assert.deepEqual(edge('Find Contact Message History For Draft'),['Tag Message History For Draft']);
assert.deepEqual(edge('Tag Message History For Draft'),['Bundle Contact Message History For Draft']);
assert.deepEqual(edge('Bundle Contact Message History For Draft'),['Find Prior Outreach For Draft']);
assert.deepEqual(edge('Find Prior Outreach For Draft'),['Tag Prior Outreach For Draft']);
assert.deepEqual(edge('Tag Prior Outreach For Draft'),['Bundle Prior Outreach For Draft']);
assert.deepEqual(edge('Bundle Prior Outreach For Draft'),['Read Draft Configuration']);
assert.deepEqual(edge('Read Draft Configuration'),['Tag Draft Configuration For Draft']);
assert.deepEqual(edge('Tag Draft Configuration For Draft'),['Bundle Draft Configuration']);
assert.deepEqual(edge('Bundle Draft Configuration'),['Personalize Follow-up Draft']);
assert.deepEqual(edge('Personalize Follow-up Draft'),['Find Existing Draft']);
assert.deepEqual(edge('Upsert Follow-up Draft'),['Prepare Event Draft Link']);
assert.deepEqual(edge('Prepare Event Draft Link'),['Upsert Event Draft Link']);
assert.deepEqual(edge('Upsert Suppression Record'),['Prepare Event Without Draft','Find Pending Drafts For Contact']);
assert.deepEqual(edge('Upsert Event Without Draft'),['Return Event Without Draft']);
assert.deepEqual(edge('Join Event Results'),['Join Contact Cancellation']);
assert.deepEqual(edge('Join Contact Cancellation'),['Respond Accepted']);
assert.deepEqual(edge('Find Pending Drafts For Contact'),['Collect Contact Draft Cancellations']);
assert.deepEqual(edge('Has Pending Contact Drafts'),['Expand Contact Draft Cancellations','No Contact Drafts To Cancel']);
assert.equal(node('Find Pending Drafts For Contact').parameters.sheetName.value,'OutreachHistory');
assert.equal(node('Find Pending Drafts For Contact').parameters.options.returnFirstMatch,false);
assert.equal(node('Find Lead Profile For Draft').parameters.sheetName.value,'Leads');
assert.equal(node('Find Contact Message History For Draft').parameters.sheetName.value,'MessageEvents');
assert.equal(node('Find Contact Message History For Draft').parameters.combineFilters,'AND');
assert.equal(node('Find Prior Outreach For Draft').parameters.sheetName.value,'OutreachHistory');
assert.equal(node('Read Draft Configuration').parameters.sheetName.value,'Configuration');
for (const name of ['Find Lead Profile For Draft','Find Contact Message History For Draft','Find Prior Outreach For Draft','Read Draft Configuration']) {
 assert.equal(node(name).alwaysOutputData,true,`${name} must continue when no context row exists`);
}
assert.equal(node('Personalize Follow-up Draft').parameters.jsCode,fs.readFileSync(path.join(__dirname,'..','workflows','meta-message-events-personalize.js'),'utf8').trimEnd());
for(const [name,file] of [['Tag Message History For Draft','meta-message-events-tag-message-context.js'],['Tag Prior Outreach For Draft','meta-message-events-tag-outreach-context.js'],['Tag Draft Configuration For Draft','meta-message-events-tag-config-context.js']]){
 assert.equal(node(name).parameters.mode,'runOnceForEachItem');
 assert.equal(node(name).parameters.jsCode,fs.readFileSync(path.join(__dirname,'..','workflows',file),'utf8').trimEnd());
}
const aggregateTemplate=fs.readFileSync(path.join(__dirname,'..','workflows','meta-message-events-context-aggregate.js'),'utf8').trimEnd();
for(const [name,field] of [['Bundle Contact Message History For Draft','message_history'],['Bundle Prior Outreach For Draft','prior_outreach'],['Bundle Draft Configuration','draft_configuration']]){
 assert.equal(node(name).parameters.mode,'runOnceForAllItems');
 assert.equal(node(name).parameters.jsCode,aggregateTemplate.replace('/*__CONTEXT_FIELD__*/',field));
}
const bundleMessage=node('Bundle Contact Message History For Draft');
const bundleOutreach=node('Bundle Prior Outreach For Draft');
const bundleConfig=node('Bundle Draft Configuration');
const contextFor=(eventId, row, intent='interested')=>({
 context_event_id:eventId,
 context_event:{provider_event_id:eventId,lead_id:`lead-${eventId}`,account_id:'account-1',platform_user_id:`user-${eventId}`,direction:'inbound',intent,triage_schema_version:1},
 context_draft:{action_required:true,outreach_id:`draft-${eventId}`,draft_text:'safe fallback'},
 context_lead:{lead_id:`lead-${eventId}`,display_name:`Lead ${eventId}`},
 context_row:row,
});
const pinnedRows=(values)=>values.map(json=>({json,pairedItem:{item:0}}));
// Native n8n 3.4.4's multirow Sheets outputs can all carry pairedItem:{item:0}.
// Explicit event IDs in JSON must therefore determine grouping and retain every row.
const event0Rows=pinnedRows([
 contextFor('event-0',{provider_event_id:'message-1',direction:'inbound'}),
 contextFor('event-0',{provider_event_id:'message-2',direction:'inbound'}),
 contextFor('event-0',{provider_event_id:'message-3',direction:'outbound'}),
]);
const messageBundles=vmRun(bundleMessage.parameters.jsCode,{$input:{all:()=>event0Rows}});
assert.equal(messageBundles.length,1,'one event with three matching messages creates one bundled item');
assert.equal(messageBundles[0].json.message_history.length,3,'all matching messages survive aggregation');
const outreachRows=pinnedRows([
 contextFor('event-0',{outreach_id:'sent-1',event_type:'sent_manual',outcome:'sent',sent_text:'first'}),
 contextFor('event-0',{outreach_id:'draft-1',event_type:'draft_created',outcome:'pending_review'}),
 contextFor('event-0',{outreach_id:'sent-2',event_type:'sent_manual',outcome:'sent',sent_text:'second'}),
 contextFor('event-0',{outreach_id:'other',event_type:'other',outcome:'logged'}),
]);
const outreachBundles=vmRun(bundleOutreach.parameters.jsCode,{$input:{all:()=>outreachRows}});
assert.equal(outreachBundles.length,1,'one event with four outreach rows creates one bundled item');
assert.equal(outreachBundles[0].json.prior_outreach.length,4,'all matching outreach rows survive aggregation');
const configRows=pinnedRows([
 contextFor('event-0',{setting_key:'draft_style',setting_value_non_secret:'formal'}),
 contextFor('event-0',{setting_key:'drafting_instruction',setting_value_non_secret:'avoid_offer_details'}),
 contextFor('event-0',{setting_key:'approved_offer_summary',setting_value_non_secret:'Do not include this fact.'}),
]);
const configBundles=vmRun(bundleConfig.parameters.jsCode,{$input:{all:()=>configRows}});
assert.equal(configBundles.length,1,'one event with three config rows creates one bundled item');
assert.equal(configBundles[0].json.draft_configuration.length,3,'all configuration rows survive aggregation');
const personalized=vmRun(node('Personalize Follow-up Draft').parameters.jsCode,{$json:{...configBundles[0].json,
 message_history:messageBundles[0].json.message_history,
 prior_outreach:outreachBundles[0].json.prior_outreach,
}});
assert.equal(personalized.json.outreach_id,'draft-event-0');
assert.doesNotMatch(personalized.json.draft_text,/Do not include this fact/,'avoid_offer_details is respected when multiple config rows are present');

// Mixed-event fixture: every upstream row still claims item 0, but the explicit key
// must produce exactly one final draft per event with complete event-scoped context.
const multiEventConfigRows=pinnedRows([
 contextFor('event-0',{setting_key:'drafting_instruction',setting_value_non_secret:'no_question'}),
 contextFor('event-0',{setting_key:'approved_offer_summary',setting_value_non_secret:'Approved fact A.'}),
 contextFor('event-1',{setting_key:'drafting_instruction',setting_value_non_secret:'avoid_offer_details'}),
 contextFor('event-1',{setting_key:'approved_offer_summary',setting_value_non_secret:'Must not appear.'}),
]);
const multiEventBundles=vmRun(bundleConfig.parameters.jsCode,{$input:{all:()=>multiEventConfigRows}});
assert.equal(multiEventBundles.length,2,'multiple source events yield exactly one bundled item per event');
assert.deepEqual(Array.from(multiEventBundles, item=>item.json.draft_configuration.length),[2,2]);
const finalDrafts=multiEventBundles.map(item=>vmRun(node('Personalize Follow-up Draft').parameters.jsCode,{$json:{...item.json,message_history:[],prior_outreach:[]}}).json);
assert.equal(finalDrafts.length,2,'each source event causes one downstream draft write');
assert.equal(new Set(finalDrafts.map(item=>item.outreach_id)).size,2,'draft IDs remain event-scoped');
assert.doesNotMatch(finalDrafts.find(item=>item.outreach_id==='draft-event-1').draft_text,/Must not appear/);
const nodeNames=w.nodes.map(x=>x.name);
assert.equal(new Set(nodeNames).size,nodeNames.length,'workflow node names are unique');
for(const [source,connection] of Object.entries(w.connections)){
 assert.ok(nodeNames.includes(source),`connection source exists: ${source}`);
 for(const branch of connection.main||[])for(const target of branch)assert.ok(nodeNames.includes(target.node),`connection target exists: ${target.node}`);
}
const code=node('Validate Message Events').parameters.jsCode;
const output=vmRun(code,{$json:{body:{events:[{provider_event_id:'m1',direction:'inbound',account_id:'biz-1',platform_user_id:'user-1'}]}}});
assert.equal(output.length,1);assert.equal(output[0].json.provider_event_id,'m1');assert.equal(output[0].json.account_id,'biz-1');
assert.throws(()=>vmRun(code,{$json:{body:{events:'bad'}}}),/non-empty events array required/);
assert.throws(()=>vmRun(code,{$json:{body:{events:[{provider_event_id:'m2',direction:'sideways'}]}}}),/invalid message direction/);
assert.throws(()=>vmRun(code,{$json:{body:{events:[{provider_event_id:'m2',direction:'inbound',account_id:'biz-1'}]}}}),/platform_user_id required/);
assert.throws(()=>vmRun(code,{$json:{body:{events:[{provider_event_id:'m'.repeat(251),direction:'inbound'}]}}}),/invalid provider_event_id/);
const rawFormula=vmRun(code,{$json:{body:{events:[{provider_event_id:'m3',direction:'inbound',account_id:'biz-1',platform_user_id:'user-1',message_text:' =1+1'}]}}});
const escaped=vmRun(node('Classify Message Events').parameters.jsCode,{$input:{all:()=>rawFormula}});assert.equal(escaped[0].json.message_text,"' =1+1");
const mapCode=node('Attach Lead Identity').parameters.jsCode;
const mapped=vmRun(mapCode,{$:name=>({item:{json:{platform_user_id:'psid-1',account_id:'biz-1'}}}),$input:{item:{json:{platform_user_id:'psid-1',account_id:'biz-1',lead_id:'lead-7',username:'known'}}}});
assert.equal(mapped.json.lead_id,'lead-7');assert.equal(mapped.json.username,'known');
const wrongAccount=vmRun(mapCode,{$:name=>({item:{json:{platform_user_id:'psid-1',account_id:'biz-2'}}}),$input:{item:{json:{platform_user_id:'psid-1',account_id:'biz-1',lead_id:'wrong-lead',username:'wrong'}}}});
assert.equal(wrongAccount.json.lead_id,'');
const event={provider_event_id:'mid-1',direction:'inbound',classification:'positive',triage_schema_version:1,intent:'interested',sentiment:'positive',summary:'Clear interest.',follow_up_needed:true,suggested_follow_up_date:'',priority:'high',suggested_reply:'Hi there, I can share details.',username:'ada',lead_id:'lead-1',account_id:'biz-1',platform_user_id:'user-1',event_at:'2026-12-05T10:00:00.000Z',received_at:'2026-12-05T10:01:00.000Z'};
const reviewedEvent={...event,classification_reviewed:true,classification:'positive',username:' =HYPERLINK("x")'};
const safeReview=vmRun(node('Preserve Human Review Fields').parameters.jsCode,{$:name=>({item:{json:event}}),$input:{item:{json:reviewedEvent}}}).json;
assert.equal(safeReview.username,"' =HYPERLINK(\"x\")");
const build=node('Build Follow-up Draft').parameters.jsCode;
const buildItem=(item,batch=[item],classifierBatch=batch)=>vmRun(build,{$:name=>{
 const all=name==='Classify Message Events'?classifierBatch:batch;
 return {item:{json:item},all:()=>all.map(json=>({json}))};
}}).json;
const draft=buildItem(event);
assert.equal(draft.action_required,true);assert.equal(draft.outreach_id,'draft-mid-1');assert.equal(draft.occurred_at,event.event_at);assert.match(draft.draft_text,/Hi ada/);assert.equal(draft.outcome,'pending_review');
const timingClassified={...event,follow_up_timing_ambiguous:true};
assert.equal(buildItem(event,[event],[timingClassified]).follow_up_timing_ambiguous,true,'transient classifier ambiguity is carried into the C5 draft path');
for(const [direction,classification] of [['outbound','positive'],['inbound','negative'],['inbound','opt_out']]){
 const intent=classification==='opt_out'?'do_not_contact':classification==='negative'?'not_interested':event.intent;
 const suppressed=buildItem({...event,direction,classification,intent,follow_up_needed:intent==='interested'});
 assert.equal(suppressed.action_required,false);assert.equal(suppressed.outreach_id,'draft-mid-1');
}
const suppressedCode=node('Prepare Suppression Record').parameters.jsCode;
const optOut=vmRun(suppressedCode,{$:name=>({item:{json:{...event,intent:'do_not_contact',classification:'opt_out',direction:'inbound',outreach_id:'draft-mid-1',occurred_at:event.event_at,created_at:event.received_at}}}),$input:{item:{json:{}}}}).json;
assert.equal(optOut.outcome,'suppressed_no_contact');assert.equal(optOut.draft_text,'');assert.equal(optOut.event_type,'other');
const canceled=vmRun(suppressedCode,{$:name=>({item:{json:{...event,intent:'do_not_contact',classification:'opt_out',direction:'inbound',outreach_id:'draft-mid-1',occurred_at:event.event_at,created_at:event.received_at}}}),$input:{item:{json:{outreach_id:'draft-mid-1',event_type:'draft_created',outcome:'pending_review',draft_text:'pending copy'}}}}).json;
assert.equal(canceled.outcome,'suppressed_no_contact');assert.equal(canceled.draft_text,'');
const alreadySent=vmRun(suppressedCode,{$:name=>({item:{json:{...event,intent:'do_not_contact',classification:'opt_out',direction:'inbound',outreach_id:'draft-mid-1',occurred_at:event.event_at,created_at:event.received_at}}}),$input:{item:{json:{outreach_id:'draft-mid-1',event_type:'sent_manual',outcome:'sent',draft_text:'old',sent_text:'already sent'}}}}).json;
assert.equal(alreadySent.outcome,'sent');assert.equal(alreadySent.sent_text,'already sent');
const safeSuppression=vmRun(suppressedCode,{$:name=>({item:{json:{...event,intent:'do_not_contact',classification:'opt_out',direction:'inbound',username:'=bad',outreach_id:'draft-mid-1',occurred_at:event.event_at,created_at:event.received_at}}}),$input:{item:{json:{outreach_id:'draft-mid-1',event_type:'sent_manual',outcome:'sent',notes:'@operator',sent_text:'sent'}}}}).json;
assert.equal(safeSuppression.username,"'=bad");assert.equal(safeSuppression.notes,"'@operator");
const followingOptOut={...event,provider_event_id:'mid-2',classification:'opt_out',intent:'do_not_contact',follow_up_needed:false,event_at:'2026-12-05T10:02:00.000Z'};
const mixedBatch=[event,followingOptOut];
const batchBuilds=mixedBatch.map(item=>buildItem(item,mixedBatch));
assert.equal(batchBuilds[0].action_required,false,'a same-batch opt-out blocks an otherwise actionable draft');
assert.equal(batchBuilds[0].processing_status,'no_contact','positive event receives contact-level suppression status');
assert.equal(batchBuilds[1].processing_status,'no_contact');
assert.equal(Object.hasOwn(batchBuilds[0],'draft_text'),false,'the positive event does not create a draft after same-contact opt-out');
assert.equal(batchBuilds[0].contact_key,batchBuilds[1].contact_key);
for(const suppressedEvent of batchBuilds){
 const noContactRecord=vmRun(suppressedCode,{$:name=>({item:{json:suppressedEvent}}),$input:{item:{json:{}}}}).json;
 assert.equal(noContactRecord.outcome,'suppressed_no_contact','both rows record the same-contact no-contact decision');
 assert.equal(noContactRecord.draft_text,'');
}
const collectCode=node('Collect Contact Draft Cancellations').parameters.jsCode;
const previousDraft={outreach_id:batchBuilds[0].outreach_id,contact_key:batchBuilds[1].contact_key,event_type:'draft_created',outcome:'pending_review',draft_text:'old pending',sent_text:''};
const otherAccountDraft={...previousDraft,outreach_id:'draft-other',contact_key:'contact-biz-2-user-1'};
const cancelResult=vmRun(collectCode,{$:name=>({all:()=>mixedBatch.map((item,i)=>({json:batchBuilds[i]}))}),$input:{all:()=>[{json:previousDraft},{json:otherAccountDraft}]}})[0].json;
assert.equal(cancelResult.cancellations.length,1);
assert.equal(cancelResult.cancellations[0].outreach_id,batchBuilds[0].outreach_id);
assert.equal(cancelResult.cancellations[0].outcome,'suppressed_no_contact');
assert.equal(cancelResult.cancellations[0].draft_text,'');
assert.equal(node('Collect Contact Draft Cancellations').parameters.jsCode,fs.readFileSync(path.join(__dirname,'..','workflows','meta-message-events-cancel-drafts.js'),'utf8').trimEnd());
for(const order of [['opt_out','negative'],['negative','opt_out']]){
 const contactEvents=order.map((classification,index)=>({
  ...event,provider_event_id:`cancel-order-${index}`,contact_key:'contact-biz-1-user-1',direction:'inbound',classification,
 }));
 const cancellation=vmRun(collectCode,{$:name=>({all:()=>contactEvents.map(json=>({json}))}),$input:{all:()=>[{json:previousDraft}]}})[0].json;
 assert.equal(cancellation.cancellations.length,1,`${order.join(',')} creates one cancellation`);
 assert.equal(cancellation.cancellations[0].outcome,'suppressed_no_contact',`${order.join(',')} keeps opt-out as the contact-level winner`);
}
const reviewed={...draft,draft_text:'human edited',sent_text:'sent manually',approval_at:'approved-at',approval_by:'operator',outcome:'sent'};
const preserved=vmRun(node('Preserve Human Draft State').parameters.jsCode,{$:name=>({item:{json:draft}}),$input:{item:{json:reviewed}}}).json;
assert.equal(preserved.draft_text,'human edited');assert.equal(preserved.sent_text,'sent manually');assert.equal(preserved.approval_at,'approved-at');assert.equal(preserved.approval_by,'operator');assert.equal(preserved.outcome,'sent');
const intentionallyCleared=vmRun(node('Preserve Human Draft State').parameters.jsCode,{$:name=>({item:{json:draft}}),$input:{item:{json:{...reviewed,draft_text:''}}}}).json;
assert.equal(intentionallyCleared.draft_text,'');
const safeDraft=vmRun(node('Preserve Human Draft State').parameters.jsCode,{$:name=>({item:{json:draft}}),$input:{item:{json:{...reviewed,draft_text:'=HYPERLINK("x")',notes:'@malicious'}}}}).json;
assert.equal(safeDraft.draft_text,"'=HYPERLINK(\"x\")");assert.equal(safeDraft.notes,"'@malicious");
const linked=vmRun(node('Prepare Event Draft Link').parameters.jsCode,{$:name=>({item:{json:name==='Build Follow-up Draft'?draft:event}})}).json;
assert.equal(linked.follow_up_draft_id,'draft-mid-1');assert.equal(linked.processing_status,'draft_created');
const noDraft=vmRun(node('Prepare Event Without Draft').parameters.jsCode,{$:name=>({item:{json:name==='Build Follow-up Draft'?{...event,processing_status:'no_contact'}:event}})}).json;
assert.equal(noDraft.processing_status,'no_contact');assert.equal(noDraft.follow_up_draft_id,'');
assert.equal(node('Upsert Event Without Draft').parameters.operation,'appendOrUpdate');
console.log('PASS Meta n8n workflow assertions, including multirow fanout regression');
function vmRun(source,context){return vm.runInNewContext('(function(){'+source+'})()',context);}
