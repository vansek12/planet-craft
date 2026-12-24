import {defineComponent,h,ref,onMounted,onBeforeUnmount} from 'vue'
import {revealInteraction,cancelInteraction} from './interactionMotion.js'
import {X} from 'lucide-vue-next'
import TechnicalDetails from './TechnicalDetails.vue'

// Small semantic primitives: one native element, full attribute/event forwarding.
export const UiButton=defineComponent({name:'UiButton',setup(_, {slots}){return ()=>h('button',{type:'button',class:'btn'},slots.default?.())}})
export const IconButton=defineComponent({name:'IconButton',props:{label:{type:String,required:true}},setup(p,{slots}){return ()=>h('button',{type:'button',class:'pc-icon-button','aria-label':p.label,title:p.label},slots.default?.())}})
export const DialogSheet=defineComponent({name:'DialogSheet',props:{labelledby:{type:String,required:true},alert:Boolean},setup(p,{slots}){return ()=>h('div',{class:'modal',role:p.alert?'alertdialog':'dialog','aria-modal':'true','aria-labelledby':p.labelledby},slots.default?.())}})
export const ProgressBar=defineComponent({name:'ProgressBar',props:{done:Number,total:Number,label:String},setup(p){return ()=>{const n=Math.max(0,Math.min(100,Math.floor((Number(p.done)||0)*100/Math.max(1,Number(p.total)||1))));return h('div',{class:'bar',role:'progressbar','aria-label':p.label,'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':n},[h('div',{class:'bar-fill',style:{width:n+'%'}})])}}})
export const Notification=defineComponent({
 name:'PcNotification',props:{item:{type:Object,required:true},dismiss:{type:String,required:true},lang:String},
 emits:['close','copy-detail'],setup(p,{emit}){
  const copy=ref(null)
  onMounted(()=>{if(p.item.type==='success')revealInteraction(copy.value,'complete')})
  onBeforeUnmount(()=>cancelInteraction(copy.value))
  return ()=>h('div',{class:['toast',p.item.type],role:p.item.type==='error'?'alert':'status'},[
   h('div',{class:'pc-notification-body'},[
    h('span',{ref:copy,class:'pc-notification-copy'},p.item.text),
    p.item.type==='error'&&p.item.detail?h(TechnicalDetails,{detail:p.item.detail,lang:p.lang,onCopy:detail=>emit('copy-detail',detail)}):null
   ]),
   p.item.type==='error'?h(IconButton,{class:'btn quiet icon sm',label:p.dismiss,onClick:()=>emit('close')},{default:()=>h(X,{size:14})}):null
  ])
 }
})
