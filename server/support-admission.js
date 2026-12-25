'use strict';
// Process-local fair admission ahead of Redis. Only domain-separated peer digests
// and Telegram update numbers are retained here, never chat IDs or content.
// The durable per-session limits, received-update markers and daily cap remain
// authoritative. State is bounded by the existing process-wide daily budget.
const DAY=86400000,MINUTE=60000;
function createFairAdmission({peerMinute,peerDay,globalMinute,globalDay}){
 let day=null,count=0,minute=[],peers=new Map(),finished=new Set();
 function enter(who,event,now){
  const d=Math.floor(now/DAY);
  if(day!==d){day=d;count=0;minute=[];peers.clear();finished.clear();}
  if(finished.has(event))return 'duplicate';
  const p=peers.get(who)||{count:0,minute:[],noticeUntil:0};
  p.minute=p.minute.filter(t=>now>=t&&now-t<MINUTE);
  const daily=p.count>=peerDay;
  if(daily||p.minute.length>=peerMinute){
   if(now>=p.noticeUntil){p.noticeUntil=daily?(d+1)*DAY:now+MINUTE;return 'peer_notice';}
   return 'peer_silent';
  }
  minute=minute.filter(t=>now>=t&&now-t<MINUTE);
  if(count>=globalDay||minute.length>=globalMinute)return 'global';
  count++;minute.push(now);p.count++;p.minute.push(now);peers.set(who,p);return 'allow';
 }
 function complete(event){if(finished.size>=globalDay)finished.delete(finished.values().next().value);finished.add(event);}
 return {enter,complete};
}
module.exports={createFairAdmission};
