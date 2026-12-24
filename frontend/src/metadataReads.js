// Immutable metadata reads, coalesced per requested key. Successful results
// are retained; rejected or incomplete responses can be retried on demand.
export function createMetadataReads(fetch,{limit=16,cacheable=()=>true}={}){
 const values=new Map(),pending=new Map()
 async function get(key){
  if(values.has(key)){const value=values.get(key);values.delete(key);values.set(key,value);return value}
  if(pending.has(key))return pending.get(key)
  const promise=Promise.resolve().then(()=>fetch(key)).then(value=>{
   if(!Array.isArray(value))throw new TypeError('Invalid metadata response')
   if(cacheable(key,value)){values.set(key,value);while(values.size>limit)values.delete(values.keys().next().value)}
   return value
  }).finally(()=>{if(pending.get(key)===promise)pending.delete(key)})
  pending.set(key,promise)
  return promise
 }
 return {get}
}
