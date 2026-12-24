// Bind the shared, cancellable motion primitives to committed Workspace DOM.
// This composable never changes data, scroll position, focus or interaction state.
import {computed, onBeforeUnmount, watch} from 'vue'
import {cancelInteraction, captureSharedMotion, playSharedMotion, revealInteraction, slideSelection} from './interactionMotion.js'
import {createAnimatedListMotion} from './animatedListMotion.js'

export function useWorkspaceMotion({master,pane,keys,selection,selectedRow,singlePane,inspecting,heading,body,unselectedPane,total}) {
  const listMotion=createAnimatedListMotion()
  let lastEffect=null, pendingHero=null, sharedAnimations=[], previousTotal
  function cancelHero() {
    for(const animation of sharedAnimations){try{animation.cancel()}catch{/* compositor closed */}}
    sharedAnimations=[]
  }
  // Capture before the event commits selection/hides the source. Never save
  // a generic row or previous unrelated ID. The shared engine matches keys.
  function beforeSelect(id,row,inspect=true) {
    const narrow=singlePane()
    if((narrow&&!inspect) || (id===selection() && (!narrow || inspecting.value)))return
    const snapshot=row?captureSharedMotion(row):null
    cancelHero();pendingHero={id,snapshot,forward:true}
  }
  function beforeBack() {
    if(!singlePane() || !inspecting.value)return
    const row=selectedRow(),snapshot=pane.value?captureSharedMotion(pane.value):null
    cancelHero();pendingHero={id:selection(),snapshot,row,forward:false}
  }
  const identities=computed(previous=>{
    const ids=keys.value
    return previous?.length===ids.length && ids.every((id,i)=>id===previous[i]) ? previous : ids
  })
  function reveal(el,kind,dir) {
    if(lastEffect && el!==lastEffect)cancelInteraction(lastEffect)
    lastEffect=el
    if(el)revealInteraction(el,kind,dir)
  }
  watch([master,identities,...(total?[total]:[])],([el,ids,count])=>{
    const structural=total && count!=null && previousTotal!=null && count!==previousTotal
    previousTotal=count
    // Actual visible, stable rows reveal as they enter the real scroll view.
    // Surviving identities stay at rest across loading or filter replacement.
    listMotion.sync(el,{structural:!!structural})
  },{flush:'post',immediate:true})

  watch([master,selection,identities,inspecting],([el,id])=>{
    if(el){const row=id==null?null:selectedRow();listMotion.settle(row);slideSelection(el,row,id)}
  },{flush:'post',immediate:true})

  watch([selection,inspecting],([id,open],[old,wasOpen])=>{
    const incoming=pendingHero;pendingHero=null
    if(lastEffect){cancelInteraction(lastEffect);lastEffect=null}
    if(incoming?.snapshot){
      const forward=incoming.forward && incoming.id===id && (!singlePane() || open)
      const back=!incoming.forward && wasOpen&&!open && (id===incoming.id||id==null)
      const destination=forward?pane.value:back&&master.value?.contains(incoming.row)?incoming.row:null
      if(destination){
        const animations=playSharedMotion(incoming.snapshot,destination)
        if(animations?.length){
          sharedAnimations=animations
          // The real icon/title carry the motion. Never transform their
          // ancestor simultaneously; only soften the newly committed body.
          if(forward && body)reveal(pane.value?.querySelector(body),'results')
          return
        }
      }
    }
    cancelHero()
    if(singlePane()){
      if(open&&!wasOpen)reveal(pane.value,'panel',1)
      else if(!open&&wasOpen)reveal(master.value,'panel',-1)
      else if(open && id!=null && id!==old)reveal(pane.value?.querySelector(heading),'results',1)
    }else if(id!=null && id!==old) {
      // The detail column is already visible. Changing its record should not
      // slide the whole workplane; only its identity changes.
      reveal(pane.value?.querySelector(heading),old==null?'panel':'results',1)
    }else if(old!=null && id==null && wasOpen && !open && unselectedPane){
      reveal(unselectedPane(),'panel',-1)
    }
  },{flush:'post'})

  onBeforeUnmount(()=>{cancelHero();pendingHero=null;listMotion.dispose();if(lastEffect)cancelInteraction(lastEffect);lastEffect=null})
  return {beforeSelect,beforeBack,syncLayout:()=>listMotion.sync(master.value,{structural:false})}
}
