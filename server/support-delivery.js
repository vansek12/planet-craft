'use strict';
// A Telegram send cannot be retried after an unproven outcome. Do not retain
// raw provider error strings, identifiers, requests, or response bodies.
const SAFE_ERRORS=['rate_limited','rejected','not_ready','invalid_reply'];
const normalize=x=>{
 if(x==='sent'||x?.delivery==='sent')return {delivery:'sent',deliveryError:null,deliveryHttpStatus:null,retryAfter:null};
 if(x?.delivery==='failed'&&SAFE_ERRORS.includes(x.deliveryError)){
  const http=Number.isSafeInteger(x.deliveryHttpStatus)&&x.deliveryHttpStatus>=400&&x.deliveryHttpStatus<500?x.deliveryHttpStatus:null;
  const retry=Number.isSafeInteger(x.retryAfter)&&x.retryAfter>=1&&x.retryAfter<=86400?x.retryAfter:null;
  return {delivery:'failed',deliveryError:x.deliveryError,deliveryHttpStatus:http,retryAfter:retry};
 }
 if(x==='failed'||x?.delivery==='failed')return {delivery:'failed',deliveryError:'legacy_unproven',deliveryHttpStatus:null,retryAfter:null};
 return {delivery:'unknown',deliveryError:'unknown',deliveryHttpStatus:Number.isSafeInteger(x?.deliveryHttpStatus)&&x.deliveryHttpStatus>=400&&x.deliveryHttpStatus<=599?x.deliveryHttpStatus:null,retryAfter:null};
};
const notReady=()=>({delivery:'failed',deliveryError:'not_ready'});
const deliveryFields=(m,now)=>{
 const delivery=m.delivery==='pending'&&now-m.attemptAt>30000||m.delivery==='pending'&&!m.attemptAt&&now-m.at>30000?'unknown':m.delivery;
 const n=delivery==='pending'?{deliveryError:null,deliveryHttpStatus:null,retryAfter:null}:normalize({...m,delivery});
 return {delivery,deliveryError:n.deliveryError,deliveryHttpStatus:n.deliveryHttpStatus,retryAfter:n.retryAfter,
  retryAt:delivery==='failed'&&SAFE_ERRORS.includes(n.deliveryError)&&Number.isSafeInteger(m.retryAt)?m.retryAt:null,
  retryAllowed:delivery==='failed'&&SAFE_ERRORS.includes(n.deliveryError)};
};
// Called only after durable reservation. If the route cannot be verified,
// no provider send took place; if it was attempted and then errored, fail closed.
async function dispatchReserved({reservation,verify,send,beforeSend=async()=>true}){
 try{if(!await verify()||!await beforeSend())return notReady();}catch{return notReady();}
 try{return normalize(await send(reservation.chatId,reservation.text,{id:reservation.id,locale:reservation.locale}));}
 catch{return normalize(null);}
}
module.exports={normalize,deliveryFields,dispatchReserved,notReady};
