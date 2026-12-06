const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const {createServer}=require('../backend/meta-relay.js');
function listen(server){return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));}
function request(port,path,method,body='',headers={}){return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path,method,headers},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));});req.on('error',reject);req.end(body);});}
function signedMessage(mid,text='Hello'){const raw=JSON.stringify({object:'instagram',entry:[{id:'biz',messaging:[{sender:{id:'person'},recipient:{id:'biz'},timestamp:1796551200000,message:{mid,text}}]}]});return {raw,signature:'sha256='+crypto.createHmac('sha256','app-secret').update(raw).digest('hex')};}
(async()=>{
  let received=0;const sinkIds=[];let releaseStall;const stallReached=new Promise(resolve=>{releaseStall=resolve;});
  const sink=http.createServer((req,res)=>{let body='';req.on('data',x=>body+=x);req.on('end',()=>{assert.equal(req.headers['x-outreach-token'],'crm-token');const events=JSON.parse(body).events;received=events.length;const mid=events[0]?.provider_event_id;sinkIds.push(mid);if(mid==='stall')releaseStall();const delay=mid==='stall'?100:0;setTimeout(()=>{if(!res.destroyed)res.writeHead(200).end('{}');},delay);});});
  const sinkPort=await listen(sink);
  const relay=createServer({appSecret:'app-secret',verifyToken:'verify-me',n8nUrl:`http://127.0.0.1:${sinkPort}/webhook/meta/message-events`,n8nToken:'crm-token'});
  const relayPort=await listen(relay);
  const ok=await request(relayPort,'/meta/instagram?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=abc123','GET');
  assert.equal(ok.status,200);assert.equal(ok.body,'abc123');
  assert.equal((await request(relayPort,'/meta/instagram?hub.mode=subscribe&hub.verify_token=no&hub.challenge=x','GET')).status,403);
  const raw=JSON.stringify({object:'instagram',entry:[{id:'biz',messaging:[{sender:{id:'person'},recipient:{id:'biz'},timestamp:1796551200000,message:{mid:'m1',text:'Hello'}}]}]});
  const signature='sha256='+crypto.createHmac('sha256','app-secret').update(raw).digest('hex');
  const accepted=await request(relayPort,'/meta/instagram','POST',raw,{'content-type':'application/json','x-hub-signature-256':signature});
  assert.equal(accepted.status,200);assert.equal(JSON.parse(accepted.body).accepted,1);assert.equal(received,1);
  assert.equal((await request(relayPort,'/meta/instagram','POST',raw,{'x-hub-signature-256':'sha256='+('0'.repeat(64))})).status,401);
  const bad='not-json';const badSig='sha256='+crypto.createHmac('sha256','app-secret').update(bad).digest('hex');
  assert.equal((await request(relayPort,'/meta/instagram','POST',bad,{'x-hub-signature-256':badSig})).status,400);
  const oversized=Buffer.alloc(10*1024*1024+1,0x61);
  assert.equal((await request(relayPort,'/meta/instagram','POST',oversized,{})).status,413);
  sinkIds.length=0;
  const incidents=[];
  const slowRelay=createServer({appSecret:'app-secret',verifyToken:'verify-me',n8nUrl:`http://127.0.0.1:${sinkPort}/webhook/meta/message-events`,n8nToken:'crm-token',timeoutMs:20,incidentLogger:line=>incidents.push(line)});
  const slowPort=await listen(slowRelay);
  const slowOne=signedMessage('stall','SENSITIVE_BODY_MARKER');const slowOnePromise=request(slowPort,'/meta/instagram','POST',slowOne.raw,{'x-hub-signature-256':slowOne.signature});
  await stallReached;const slowTwo=signedMessage('after-timeout-queued');const slowTwoPromise=request(slowPort,'/meta/instagram','POST',slowTwo.raw,{'x-hub-signature-256':slowTwo.signature});
  assert.equal((await slowOnePromise).status,503);assert.equal((await slowTwoPromise).status,503);
  await new Promise(resolve=>setTimeout(resolve,120));
  assert.deepEqual(sinkIds,['stall'],'timed-out request poisons the queue before later requests reach n8n');
  assert.deepEqual(incidents,['[meta-relay] forward_queue_poisoned category=downstream_timeout'],'timeout poison emits one sanitized operator incident');
  assert.equal(incidents.join('').includes('SENSITIVE_BODY_MARKER'),false,'incident excludes message content');
  assert.equal(incidents.join('').includes('stall'),false,'incident excludes provider event identifiers');
  assert.equal(incidents.join('').includes('crm-token'),false,'incident excludes credentials');
  assert.equal(incidents.join('').includes('app-secret'),false,'incident excludes signing secrets');
  const afterPoison=signedMessage('after-timeout-new');
  assert.equal((await request(slowPort,'/meta/instagram','POST',afterPoison.raw,{'x-hub-signature-256':afterPoison.signature})).status,503);
  await new Promise(resolve=>slowRelay.close(resolve));

  let rejectSinkCalls=0;let releaseRejected;const rejectedReached=new Promise(resolve=>{releaseRejected=resolve;});
  const rejectSink=http.createServer((req,res)=>{let body='';req.on('data',x=>body+=x);req.on('end',()=>{rejectSinkCalls+=1;if(rejectSinkCalls===1){releaseRejected();res.writeHead(500).end('busy');}else res.writeHead(200).end('{}');});});
  const rejectSinkPort=await listen(rejectSink);const rejectRelay=createServer({appSecret:'app-secret',verifyToken:'verify-me',n8nUrl:`http://127.0.0.1:${rejectSinkPort}/webhook/meta/message-events`,n8nToken:'crm-token'});const rejectPort=await listen(rejectRelay);
  const rejectOne=signedMessage('http-500-first');const rejectOnePromise=request(rejectPort,'/meta/instagram','POST',rejectOne.raw,{'x-hub-signature-256':rejectOne.signature});
  await rejectedReached;const rejectTwo=signedMessage('http-500-queued');const rejectTwoPromise=request(rejectPort,'/meta/instagram','POST',rejectTwo.raw,{'x-hub-signature-256':rejectTwo.signature});
  assert.equal((await rejectOnePromise).status,503);assert.equal((await rejectTwoPromise).status,503);assert.equal(rejectSinkCalls,1,'non-2xx poisons the queue before subsequent forwarding');
  await new Promise(resolve=>rejectRelay.close(resolve));await new Promise(resolve=>rejectSink.close(resolve));

  let active=0,maxActive=0;const order=[];let releaseFirst;
  const firstReached=new Promise(resolve=>{releaseFirst=resolve;});
  const orderedSink=http.createServer((req,res)=>{let body='';req.on('data',x=>body+=x);req.on('end',()=>{active+=1;maxActive=Math.max(maxActive,active);const mid=JSON.parse(body).events[0].provider_event_id;order.push(mid);if(mid==='ordered-1')releaseFirst();setTimeout(()=>{active-=1;if(!res.destroyed)res.writeHead(200).end('{}');},80);});});
  const orderedSinkPort=await listen(orderedSink);
  const orderedRelay=createServer({appSecret:'app-secret',verifyToken:'verify-me',n8nUrl:`http://127.0.0.1:${orderedSinkPort}/webhook/meta/message-events`,n8nToken:'crm-token',maxPendingForwards:4});
  const orderedRelayPort=await listen(orderedRelay);
  const one=signedMessage('ordered-1');const onePromise=request(orderedRelayPort,'/meta/instagram','POST',one.raw,{'x-hub-signature-256':one.signature});
  await firstReached;
  const two=signedMessage('ordered-2');const twoPromise=request(orderedRelayPort,'/meta/instagram','POST',two.raw,{'x-hub-signature-256':two.signature});
  const [oneResult,twoResult]=await Promise.all([onePromise,twoPromise]);
  assert.equal(oneResult.status,200);assert.equal(twoResult.status,200);
  assert.equal(maxActive,1,'verified Meta requests reach n8n one at a time');
  assert.deepEqual(order,['ordered-1','ordered-2'],'queued requests preserve forwarding order');
  await new Promise(resolve=>orderedRelay.close(resolve));await new Promise(resolve=>orderedSink.close(resolve));

  let releaseQueueFirst;const queueFirstReached=new Promise(resolve=>{releaseQueueFirst=resolve;});
  const queueSink=http.createServer((req,res)=>{let body='';req.on('data',x=>body+=x);req.on('end',()=>{const mid=JSON.parse(body).events[0].provider_event_id;if(mid==='queue-1')releaseQueueFirst();setTimeout(()=>{if(!res.destroyed)res.writeHead(200).end('{}');},100);});});
  const queueSinkPort=await listen(queueSink);
  const boundedRelay=createServer({appSecret:'app-secret',verifyToken:'verify-me',n8nUrl:`http://127.0.0.1:${queueSinkPort}/webhook/meta/message-events`,n8nToken:'crm-token',maxPendingForwards:1});
  const boundedPort=await listen(boundedRelay);const queueOne=signedMessage('queue-1');const queuePromise=request(boundedPort,'/meta/instagram','POST',queueOne.raw,{'x-hub-signature-256':queueOne.signature});
  await queueFirstReached;const queueTwo=signedMessage('queue-2');
  const saturated=await request(boundedPort,'/meta/instagram','POST',queueTwo.raw,{'x-hub-signature-256':queueTwo.signature});
  assert.equal(saturated.status,503,'full forwarding queue requests a Meta retry');assert.equal((await queuePromise).status,200);
  const queueThree=signedMessage('queue-3');assert.equal((await request(boundedPort,'/meta/instagram','POST',queueThree.raw,{'x-hub-signature-256':queueThree.signature})).status,200,'queue saturation alone does not poison forwarding');
  await new Promise(resolve=>boundedRelay.close(resolve));await new Promise(resolve=>queueSink.close(resolve));
  await new Promise(resolve=>relay.close(resolve));await new Promise(resolve=>sink.close(resolve));
  assert.throws(()=>createServer({appSecret:'a',verifyToken:'b',n8nUrl:'https://example.com',n8nToken:'c'}),/loopback/);
  assert.throws(()=>createServer({appSecret:'a',verifyToken:'b',n8nUrl:'http://127.0.0.1:5678',n8nToken:'c',maxPendingForwards:0}),/maxPendingForwards/);
  console.log('PASS 32 Meta relay HTTP integration assertions');
})().catch(e=>{console.error(e);process.exitCode=1;});

