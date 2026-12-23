// Latest request wins; never let two native compositor writes race.
export function materialQueue(apply,publish){
 let pending=null,running=false,revision=0
 async function drain(){if(running)return;running=true
  try{while(pending){const request=pending;pending=null;let result='opaque'
    try{result=await apply(request.enabled,request.dark,request.theme)}catch{}
    if(request.id===revision)publish(request.enabled&&['acrylic','mica'].includes(result)?result:'opaque')
  }}finally{running=false}}
 return (enabled,dark,theme)=>{if(!enabled)publish('opaque');pending={id:++revision,enabled,dark,theme};return drain()}
}
export async function compactGeometry(win,Size){
 const maximized=await win.isMaximized()
 if(maximized)await win.unmaximize()
 try{const pos=await win.outerPosition(),size=await win.innerSize(),scale=await win.scaleFactor()
   const previous={maximized,x:pos.x,y:pos.y,width:size.width/scale,height:size.height/scale}
   await win.setSize(new Size(952,626));return previous
 }catch(e){if(maximized)await win.maximize();throw e}
}
export async function restoreGeometry(win,Size,Position,before){
 const wasMax=await win.isMaximized()
 if(wasMax)await win.unmaximize()
 try{const now=await win.outerPosition()
   if(now.x!==before.x||now.y!==before.y)await win.setPosition(new Position(before.x,before.y))
   await win.setSize(new Size(before.width,before.height))
   if(before.maximized)await win.maximize()
 }catch(e){if(wasMax)await win.maximize();throw e}
}