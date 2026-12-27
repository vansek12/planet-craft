// Public, non-authoritative launcher hints. The official server independently
// enforces mutations; unavailable or invalid replies cannot disable features.
export const remoteFeatureDefaults=Object.freeze({
 socialRegistrations:true,friendRequests:true,legacyShares:true,
 packCreation:true,packJoin:true,packWrites:true,
})
const keys=Object.keys(remoteFeatureDefaults)
const obj=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const own=(o,k)=>Object.hasOwn(o,k)
const exactKeys=(o,ks)=>obj(o)&&Object.keys(o).length===ks.length&&ks.every(k=>own(o,k))
const revision=v=>v===null||(Number.isSafeInteger(v)&&v>=0)
export function cachedRemoteFeatures(cache){
 if(!obj(cache)||cache.schema!==1||!exactKeys(cache.flags,keys)||keys.some(k=>typeof cache.flags[k]!=='boolean'))
  return {...remoteFeatureDefaults}
 return Object.fromEntries(keys.map(k=>[k,cache.flags[k]]))
}
export function mergeRemoteFeatures(current,reply){
 if(!obj(reply)||typeof reply.available!=='boolean'||!exactKeys(reply.flags,keys)||
    !exactKeys(reply.revisions,['social','packs'])||!revision(reply.revisions.social)||!revision(reply.revisions.packs)||
    keys.some(k=>reply.flags[k]!==null&&typeof reply.flags[k]!=='boolean'))
  return null
 // A store that explicitly reports no revision is not authoritative. Preserve
 // the cached value; do not treat null as disabled, or accept a stale guess.
 const result=cachedRemoteFeatures({schema:1,flags:current})
 for(const k of keys){
  const validStore=['socialRegistrations','friendRequests','legacyShares'].includes(k)
   ?reply.revisions.social!==null:reply.revisions.packs!==null
  if(validStore&&typeof reply.flags[k]==='boolean')result[k]=reply.flags[k]
 }
 return result
}
export function remoteFeatureForSocialAction(kind){
 if(kind==='add'||kind==='accept')return 'friendRequests'
 if(kind==='share'||kind==='sync_pack')return 'legacyShares'
 return null
}
export function remoteFeatureForLiveAction(kind){
 if(kind==='live_create')return 'packCreation'
 if(kind==='live_join')return 'packJoin'
 if(kind==='live_role'||kind==='live_rollback')return 'packWrites'
 return null
}
