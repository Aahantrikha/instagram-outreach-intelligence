function isAllowedN8nEndpoint(value){
  try{
    const u=new URL(value);
    return u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname.toLowerCase())&&u.port==='5678'&&!u.username&&!u.password&&!u.search&&!u.hash;
  }catch{return false;}
}
function isAllowedCrmEndpoint(value){
  if(isAllowedN8nEndpoint(value))return true;
  try{
    const u=new URL(value);
    return u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname.toLowerCase())&&u.port==='8789'&&['/api/leads','/api/enrich'].includes(u.pathname)&&!u.username&&!u.password&&!u.search&&!u.hash;
  }catch{return false;}
}
if(typeof module!=='undefined'&&module.exports)module.exports={isAllowedN8nEndpoint,isAllowedCrmEndpoint};else globalThis.OutreachN8nEndpoint={isAllowedN8nEndpoint,isAllowedCrmEndpoint};
