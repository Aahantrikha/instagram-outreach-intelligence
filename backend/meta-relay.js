const http = require('node:http');
const { verifySignature, extractMetaEvents } = require('./meta-webhook.js');

const MAX_BODY = 10 * 1024 * 1024;
const DEFAULT_MAX_PENDING_FORWARDS = 32;
function safeEqual(a, b) {
  const crypto = require('node:crypto');
  const aa=Buffer.from(String(a)); const bb=Buffer.from(String(b));
  return aa.length===bb.length && crypto.timingSafeEqual(aa,bb);
}
function createForwardQueue(maxPending, incidentLogger) {
  let tail = Promise.resolve();
  let pending = 0;
  let poisoned = false;
  let poisonReason = '';
  const poisonedError = () => {
    const error = new Error(poisonReason || 'Meta relay forwarding queue is poisoned');
    error.code = 'FORWARD_QUEUE_POISONED';
    return error;
  };
  return task => {
    if (poisoned) return Promise.reject(poisonedError());
    if (pending >= maxPending) {
      const error = new Error('Meta relay forwarding queue is full');
      error.code = 'FORWARD_QUEUE_FULL';
      return Promise.reject(error);
    }
    pending += 1;
    const current = tail.then(async () => {
      if (poisoned) throw poisonedError();
      try {
        return await task();
      } catch (error) {
        // A failed/ambiguous delivery may still be executing in n8n. Do not
        // start another Sheets mutation until an operator checks executions.
        if (!poisoned) {
          poisoned = true;
          poisonReason = error?.code === 'DOWNSTREAM_HTTP_ERROR'
            ? 'downstream_http_error'
            : (error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT' ? 'downstream_timeout' : 'downstream_transport_error');
          const incident = `[meta-relay] forward_queue_poisoned category=${poisonReason}`;
          try {
            if (incidentLogger) incidentLogger(incident);
            else process.stderr.write(`${incident}\n`);
          } catch { /* A logging failure must not release the poisoned queue. */ }
        }
        throw error;
      }
    }, async () => {
      if (poisoned) throw poisonedError();
      return task();
    });
    tail = current.then(() => undefined, () => undefined);
    return current.finally(() => { pending -= 1; });
  };
}
function createServer(config) {
  const { appSecret, verifyToken, n8nUrl, n8nReadReceiptsUrl, n8nToken, processEvents, serializeWrite, timeoutMs = 15000,
    maxPendingForwards = DEFAULT_MAX_PENDING_FORWARDS, incidentLogger } = config;
  const direct = typeof processEvents === 'function';
  if (!appSecret || !verifyToken || (!direct && (!n8nUrl || !n8nToken))) throw new Error('Missing relay configuration');
  if (!Number.isInteger(maxPendingForwards) || maxPendingForwards < 1 || maxPendingForwards > 1024) {
    throw new Error('maxPendingForwards must be an integer from 1 to 1024');
  }
  let receiptTarget;
  let target;
  if (!direct) {
    target = new URL(n8nUrl);
    if (!['localhost','127.0.0.1','::1'].includes(target.hostname)) throw new Error('n8n relay target must be loopback');
    if (n8nReadReceiptsUrl) receiptTarget = new URL(n8nReadReceiptsUrl);
    else {
      const messagePath = target.pathname.replace(/\/$/, '');
      if (!messagePath.endsWith('/meta/message-events')) throw new Error('N8N_READ_RECEIPTS_WEBHOOK_URL is required for a custom message webhook path');
      receiptTarget = new URL(target.href);
      receiptTarget.pathname = messagePath.replace(/\/meta\/message-events$/, '/meta/read-receipts');
    }
    if (!['localhost','127.0.0.1','::1'].includes(receiptTarget.hostname)) throw new Error('n8n receipt relay target must be loopback');
  }
  // Serialize verified deliveries so identity, retry, and suppression logic
  // cannot race within this local process.
  const enqueueForward = createForwardQueue(maxPendingForwards, incidentLogger);
  return http.createServer(async (req,res) => {
    let url; try { url=new URL(req.url,'http://localhost'); } catch { res.writeHead(400).end('Invalid request target'); return; }
    if(url.pathname !== '/meta/instagram') { res.writeHead(404).end(); return; }
    if(req.method==='GET') {
      const q=url.searchParams;
      if(q.get('hub.mode')!=='subscribe'||!safeEqual(q.get('hub.verify_token')||'',verifyToken)||!q.get('hub.challenge')) { res.writeHead(403).end('Forbidden'); return; }
      res.writeHead(200,{'Content-Type':'text/plain'}).end(q.get('hub.challenge')); return;
    }
    if(req.method!=='POST') { res.writeHead(405).end(); return; }
    const chunks=[]; let size=0;
    try {
      for await (const chunk of req) { size+=chunk.length; if(size>MAX_BODY){res.writeHead(413).end();req.resume();return;} chunks.push(chunk); }
      const raw=Buffer.concat(chunks);
      if(!verifySignature(raw,req.headers['x-hub-signature-256'],appSecret)){res.writeHead(401).end('Invalid signature');return;}
      let payload; try { payload=JSON.parse(raw.toString('utf8')); } catch { res.writeHead(400).end('Invalid JSON'); return; }
      const events=extractMetaEvents(payload,new Date().toISOString());
      if(!events.length){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({accepted:0}));return;}
      let relay;
      try {
        relay=await enqueueForward(async()=>{
          if (direct) return await (serializeWrite ? serializeWrite(() => processEvents(events)) : processEvents(events));
          const groups=[
            {target,events:events.filter(event=>event.event_kind==='message')},
            {target:receiptTarget,events:events.filter(event=>event.event_kind==='read_receipt')}
          ];
          for(const group of groups){
            if(!group.events.length) continue;
            const response=await fetch(group.target,{method:'POST',headers:{'Content-Type':'application/json','X-Outreach-Token':n8nToken},body:JSON.stringify({events:group.events}),signal:AbortSignal.timeout(timeoutMs)});
            if(!response.ok){const error=new Error('n8n returned a non-success response');error.code='DOWNSTREAM_HTTP_ERROR';throw error;}
          }
          return {ok:true};
        });
      } catch {
        res.writeHead(503).end('CRM temporarily unavailable; retry delivery'); return;
      }
      if(!relay.ok){res.writeHead(503).end('CRM temporarily unavailable');return;}
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({accepted:events.length}));
    } catch { if(!res.headersSent) res.writeHead(500).end('Relay error'); }
  });
}
if(require.main===module){
  const port=Number(process.env.META_RELAY_PORT||8788);
  const server=createServer({appSecret:process.env.META_APP_SECRET,verifyToken:process.env.META_VERIFY_TOKEN,n8nUrl:process.env.N8N_MESSAGE_WEBHOOK_URL,n8nReadReceiptsUrl:process.env.N8N_READ_RECEIPTS_WEBHOOK_URL,n8nToken:process.env.N8N_MESSAGE_WEBHOOK_TOKEN,maxPendingForwards:Number(process.env.META_RELAY_MAX_PENDING_FORWARDS||DEFAULT_MAX_PENDING_FORWARDS)});
  server.listen(port,'127.0.0.1',()=>process.stdout.write(`Meta relay listening on 127.0.0.1:${port}\n`));
}
module.exports={createServer};

