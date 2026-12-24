// Latest request wins; never let two native compositor writes race.
export function materialQueue(apply,publish){
 let pending=null,running=false,revision=0
 async function drain(){if(running)return;running=true
  try{while(pending){const request=pending;pending=null;let result='opaque'
    try{result=await apply(request.enabled,request.dark,request.theme,request.cornerRadius,request.rememberGeometry)}catch{}
    // Mica samples the user's wallpaper, not the live windows behind us.
    const supported=result==='acrylic'||(result==='mica'&&request.theme!=='liquid-glass')
    if(request.id===revision)publish(request.enabled&&supported?result:'opaque')
  }}finally{running=false}}
 return (enabled,dark,theme,cornerRadius,rememberGeometry)=>{if(!enabled)publish('opaque');pending={id:++revision,enabled,dark,theme,cornerRadius,rememberGeometry};return drain()}
}
