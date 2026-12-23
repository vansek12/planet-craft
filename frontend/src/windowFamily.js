// A native resize is a consequence of changing window family, not a render side effect.
// At startup the native owner already restored its saved Command Center geometry.
export const windowFamily = name => ['home','friends','tasks'].includes(name) ? 'command' : name === 'library' ? 'library' : name === 'settings' ? 'settings' : 'workspace'
export function familyRequests(apply, report = () => {}) {
 let current='command',requested='command',pending=null
 async function drain(){
  try{
   while(current!==requested){const next=requested;try{await apply(next);current=next}catch(error){if(next===requested){report(error);break}}}
  }finally{pending=null}
 }
 return family=>{if(!family)return; requested=family;if(current===requested&&!pending)return;return pending||(pending=Promise.resolve().then(drain))}
}