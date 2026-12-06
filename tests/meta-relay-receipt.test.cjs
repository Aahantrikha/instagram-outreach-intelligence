const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const http=require('node:http');
const {createServer}=require('../backend/meta-relay.js');
function listen(server){return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));}
function request(port,body){return new Promise((resolve,reject)=>{const raw=JSON.stringify(body);const signature='sha256='+crypto.createHmac('sha256','app-secret').update(raw).digest('hex');const req=http.request({hostname:'127.0.0.1',port,path:'/meta/instagram',method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':signature}},res=>{let text='';res.on('data',chunk=>text+=chunk);res.on('end',()=>resolve({status:res.statusCode,body:text}));});req.on('error',reject);req.end(raw);});}
(async()=>{
 const received=[];
 const sink=http.createServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>{received.push({url:req.url,events:JSON.parse(raw).events});res.writeHead(200).end('{}');});});
 const port=await listen(sink);
 assert.throws(()=>createServer({appSecret:'app-secret',verifyToken:'verify-token',n8nUrl:`http://127.0.0.1:${port}/webhook/custom-message-path`,n8nToken:'relay-secret'}),/N8N_READ_RECEIPTS_WEBHOOK_URL is required/);
 const relay=createServer({appSecret:'app-secret',verifyToken:'verify-token',n8nUrl:`http://127.0.0.1:${port}/webhook/meta/message-events`,n8nToken:'relay-secret'});
 const relayPort=await listen(relay);
 const event={object:'instagram',entry:[{id:'biz',messaging:[
  {sender:{id:'person'},recipient:{id:'biz'},timestamp:1796551200000,message:{mid:'m-1',text:'Hello'}},
  {sender:{id:'biz'},recipient:{id:'person'},timestamp:1796551200001,read:{watermark:1796551200001}}
 ]}]};
 const response=await request(relayPort,event);
 assert.equal(response.status,200);assert.equal(JSON.parse(response.body).accepted,2);
 assert.equal(received.length,2);assert.equal(received[0].url,'/webhook/meta/message-events');assert.equal(received[0].events[0].event_kind,'message');
 assert.equal(received[1].url,'/webhook/meta/read-receipts');assert.equal(received[1].events[0].event_kind,'read_receipt');
 assert.equal(received[1].events[0].account_id,'biz');assert.equal(JSON.parse(received[1].events[0].read_payload_json).watermark,1796551200001);
 await new Promise(resolve=>relay.close(resolve));await new Promise(resolve=>sink.close(resolve));
 console.log('PASS 8 Meta read-receipt relay assertions');
})().catch(error=>{console.error(error);process.exitCode=1;});
