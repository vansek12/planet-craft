import {computed,onBeforeUnmount,ref,watch} from 'vue'

// Both existing workspaces use the same bounded logical-pixel pane geometry.
// Pointer preview is local and persists only on release (no disk write per pixel).
export function useWorkspacePane(root,{width,commit,fallback=480,min=240,threshold=570}){
  const area=ref(840),draft=ref(null)
  let observer=null
  function measure(){const n=root.value?.clientWidth;if(n>0)area.value=n}
  watch(root,el=>{
    observer?.disconnect();observer=null
    if(el){measure();const RO=el.ownerDocument?.defaultView?.ResizeObserver;if(RO){observer=new RO(measure);observer.observe(el)}}
  },{flush:'post',immediate:true})
  const narrow=computed(()=>area.value<threshold)
  const max=computed(()=>Math.max(min,Math.min(640,area.value-240-8)))
  const bounded=value=>Math.round(Math.max(min,Math.min(max.value,Number.isFinite(Number(value))?Number(value):fallback)))
  const actual=computed(()=>bounded(draft.value??width()??fallback))
  const dragging=computed(()=>draft.value!==null)
  function preview(value){draft.value=value==null?null:bounded(value)}
  function save(value){const next=bounded(value);draft.value=null;commit(next)}
  onBeforeUnmount(()=>observer?.disconnect())
  return {area,narrow,max,actual,dragging,preview,save}
}

// Keep the real first visible record relative to the safe chrome edge when a
// pane changes width. A pinned-at-top port stays exactly at zero.
function safeTop(port){return port.getBoundingClientRect().top+(Number.parseFloat(port.ownerDocument.defaultView.getComputedStyle(port).scrollPaddingTop)||0)}
export function capturePaneAnchor(port,selector){
  if(!port||!port.clientWidth||!port.clientHeight)return null
  if(port.scrollTop<=1)return {atTop:true,port}
  const top=safeTop(port),rows=port.querySelectorAll(selector)
  let row
  // Bound inspection without modifying large result lists.
  for(let i=0;i<rows.length;i++){const candidate=rows[i];if(candidate.getBoundingClientRect().bottom>top+1){row=candidate;break}}
  return row?{port,row,offset:row.getBoundingClientRect().top-top}:null
}
export function recoverPaneAnchor(anchor){
  const port=anchor?.port
  if(!port?.isConnected||!port.clientWidth||!port.clientHeight)return
  if(anchor.atTop){port.scrollTop=0;return}
  if(anchor.row?.isConnected&&port.contains(anchor.row))port.scrollTop+=anchor.row.getBoundingClientRect().top-safeTop(port)-anchor.offset
}
