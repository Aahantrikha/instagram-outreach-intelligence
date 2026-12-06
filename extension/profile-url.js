(function(root){
  const reserved=new Set(['accounts','about','developer','directory','direct','explore','legal','privacy','reels','stories','web']);
  function usernameFromProfileUrl(value){
    try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;if(!['instagram.com','www.instagram.com'].includes(u.hostname.toLowerCase()))return null;const parts=u.pathname.split('/').filter(Boolean);if(parts.length!==1||reserved.has(parts[0].toLowerCase()))return null;return /^[a-zA-Z0-9._]{1,30}$/.test(parts[0])?parts[0]:null;}catch{return null;}
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={usernameFromProfileUrl};else root.OutreachProfileUrl={usernameFromProfileUrl};
})(globalThis);
