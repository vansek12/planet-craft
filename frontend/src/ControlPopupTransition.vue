<script setup>
// A visual-only transition. The caller owns focus, closing and value changes.
// Every pending leave owns the Vue removal callback, including on route unmount.
import {nextTick,onBeforeUnmount} from 'vue'
import {captureMotionBox,morphInteraction,cancelInteraction} from './interactionMotion.js'

import {createActionMenuMotion} from './actionMenuMotion.js'
const props=defineProps({anchor:Object,prepare:Function,stagger:Boolean})
const stagger=props.stagger?createActionMenuMotion():null
function cancelVisual(el){if(stagger)stagger.cancel(el);else cancelInteraction(el)}
let element=null,disposed=false
const pending=new Map(),MAX_TRANSITION_MS=600
function current(record){return pending.get(record.el)===record}
function complete(record,remove=true){
 if(!current(record))return
 pending.delete(record.el);clearTimeout(record.timer)
 if(remove&&!record.reverse)record.el.removeAttribute('data-pc-popup-moving')
 if(remove)record.done()
}
function track(el,done,reverse){
 const prior=pending.get(el);if(prior)complete(prior,false)
 const record={el,done,reverse,timer:undefined};pending.set(el,record);return record
}
onBeforeUnmount(()=>{
 disposed=true
 // A v-if child may already be leaving a Teleport. It is no longer in
 // Vue's current vnode tree, so cancelling its compositor alone cannot remove it.
 for(const record of [...pending.values()]){
  complete(record,record.reverse)
  cancelVisual(record.el)
 }
 cancelVisual(element);element=null
})
function present(el){el.setAttribute('data-pc-popup-moving','');element=el;el.inert=false;el.removeAttribute('aria-hidden')}
function dismiss(el){
 el.setAttribute('data-pc-popup-moving','')
 el.inert=true
 const focused=el.ownerDocument?.activeElement;if(el.contains(focused))focused?.blur()
 el.setAttribute('aria-hidden','true')
}
function finishAnimation(record,animation){
 if(!animation){complete(record);return}
 // Bounded removal even if a compositor promise is lost while hidden/closed.
 record.timer=setTimeout(()=>{if(current(record)){cancelVisual(record.el);complete(record)}},MAX_TRANSITION_MS)
 const finish=()=>complete(record)
 Promise.resolve(animation.finished).then(finish,finish)
}
async function enter(el,done){
 if(disposed){done();return}
 const record=track(el,done,false)
 // The teleported element must first have its final measured position.
 await nextTick();if(!current(record))return
 try{props.prepare?.()}catch{complete(record);return}
 await nextTick();if(!current(record))return
 start(record)
}
function leave(el,done){
 if(disposed){cancelVisual(el);done();return}
 start(track(el,done,true))
}
function start(record){
 let animation
 try{
  if(stagger)animation=stagger.play(record.el,props.anchor,record.reverse)
  else {const box=captureMotionBox(props.anchor);if(box)animation=morphInteraction(record.el,box,{kind:'menu',profile:'menu',scale:true,reverse:record.reverse});else cancelVisual(record.el)}
 }
 catch{cancelVisual(record.el)}
 finishAnimation(record,animation)
}
function aborted(el=element){const record=pending.get(el);if(record)complete(record,false)}
function removed(el){const record=pending.get(el);if(record)complete(record,false);cancelVisual(el);if(element===el)element=null}
</script>
<template>
 <Transition :css="false" @before-enter="present" @enter="enter" @enter-cancelled="aborted" @before-leave="dismiss" @leave="leave" @leave-cancelled="aborted" @after-leave="removed"><slot/></Transition>
</template>
