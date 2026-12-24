// Update only mounted ranges on real input or a coalesced DOM change. Other
// native controls, including RAM's accessible hidden range and color ramps,
// continue to own their original interaction behavior.
const selector='.cc-flow input[type="range"]:not(.ram-native-input)'
export function syncControlRanges(root){
 if(!root)return
 for(const el of root.querySelectorAll(selector)){
  const min=el.min===''?0:Number(el.min),max=el.max===''?100:Number(el.max),value=el.valueAsNumber
  const p=Number.isFinite(value)&&max>min?Math.max(0,Math.min(100,(value-min)/(max-min)*100)):0
  const percent=p.toFixed(2)+'%'
  if(el.style.getPropertyValue('--pc-range-fill')!==percent)el.style.setProperty('--pc-range-fill',percent)
  el.dataset.pcRangeStyled='true'
 }
}
export function installControlRanges(root){
 const doc=root?.ownerDocument,view=doc?.defaultView
 if(!view||!root)return()=>{}
 let frame=0,stopped=false
 const update=()=>{frame=0;if(!stopped)syncControlRanges(root)}
 const queue=()=>{if(!frame&&!stopped)frame=view.requestAnimationFrame(update)}
 const onInput=e=>{if(e.target.matches?.(selector))syncControlRanges(root)}
 const observer=new view.MutationObserver(queue)
 observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['min','max','step','value','disabled','open']})
 root.addEventListener('input',onInput);root.addEventListener('change',onInput)
 doc.addEventListener('pc-control-ranges-update',queue)
 queue()
 return()=>{stopped=true;if(frame)view.cancelAnimationFrame(frame);observer.disconnect();root.removeEventListener('input',onInput);root.removeEventListener('change',onInput);doc.removeEventListener('pc-control-ranges-update',queue)}
}
