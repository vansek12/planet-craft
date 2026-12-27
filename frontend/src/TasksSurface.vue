<script setup>
import {computed,ref,onMounted,onBeforeUnmount,watch} from 'vue';
import { ArrowLeft, ArrowDownToLine, CircleCheck, CircleAlert, Gamepad2, ListChecks, Pause, Play, X, FileText, Square, ChevronRight } from 'lucide-vue-next';
import {ProgressBar} from './uiPrimitives.js';
import TechnicalDetails from './TechnicalDetails.vue';
import {resultLabel} from './sessionResult.js';
import {taskMeasure} from './taskActivity.js';
import AnimatedCount from './AnimatedCount.vue';
import {byteUnitKey,formatTransferCount,exactBytes} from './animatedCount.js';
import './tasksSurface.css'
import {reconcileMotionRows,disposeMotionContainer,revealInteraction} from './interactionMotion.js';
const p=defineProps({tasks:{type:Array,required:true},sessions:{type:Array,required:true},lang:{type:String,default:'en'},formatBytes:{type:Function,required:true},formatSpeed:{type:Function,required:true}});
const emit=defineEmits(['back','transfer','cancel','dismiss','clear-done','stop','logs','visit','copy-detail']);
const taskBody=ref(null);
const titleEl=ref(null),historyLimit=ref(25);
const ru=computed(()=>p.lang==='ru');
const w=computed(()=>ru.value?{
  title:'Задачи',back:'Назад',active:'В процессе',games:'Игровые сеансы',history:'Недавние',empty:'Сейчас задач нет',hint:'Здесь появятся загрузки и запущенные сборки.',pause:'Приостановить',resume:'Продолжить',cancel:'Отменить',paused:'Приостановлено',cancelling:'Отмена…',logs:'Журнал',stop:'Остановить',done:'Завершено',error:'Ошибка',dismiss:'Скрыть запись',clear:'Очистить завершённые',more:'Показать ещё',session:'Только этот запуск лаунчера',idle:'Нет активных операций',status:'В работе',busy:'Выполняется',activeCount:'Операции',gameCount:'Сеансы'
}:{
  title:'Tasks',back:'Back',active:'In progress',games:'Game sessions',history:'Recent',empty:'No tasks right now',hint:'Downloads and running instances will appear here.',pause:'Pause',resume:'Resume',cancel:'Cancel',paused:'Paused',cancelling:'Cancelling…',logs:'Log',stop:'Stop',done:'Completed',error:'Error',dismiss:'Dismiss entry',clear:'Clear completed',more:'Show more',session:'This launcher session only',idle:'No active operations',status:'In progress',busy:'Working',activeCount:'Operations',gameCount:'Sessions'
});
const stopText=s=>s.phase==='running'?(ru.value?'Остановить игру':'Stop game'):(ru.value?'Отменить запуск':'Cancel launch');
const active=computed(()=>p.tasks.filter(t=>t.status==='active').map(t=>({t,meter:taskMeasure(t)})));
const history=computed(()=>p.tasks.filter(t=>t.status==='done'||t.status==='error'));
const completed=computed(()=>history.value.some(t=>t.status==='done'));
const summary=computed(()=>[active.value.length?`${w.value.activeCount}: ${active.value.length}`:'',p.sessions.length?`${w.value.gameCount}: ${p.sessions.length}`:''].filter(Boolean).join(' · ') || w.value.idle);
function cancel(t) {
 if(t.status!=='active'||t.pending||t.cancelled||!t.onCancel)return;
 emit('cancel',t.id);
}
function transfer(t,action){if(t.status==='active'&&t.transfer&&!t.pending&&!t.cancelled)emit('transfer',t,action);}
const completedKeys=new Set();let readyForCompletion=false;
function updateTasksMotion(){reconcileMotionRows(taskBody.value,{structural:true});for(const t of history.value){if(t.status!=='done'||completedKeys.has(t.id))continue;completedKeys.add(t.id);if(readyForCompletion){const row=[...taskBody.value?.querySelectorAll('[data-task-history]')||[]].find(el=>el.dataset.motionKey==='task:'+t.id);revealInteraction(row?.querySelector('.ts-mark'),'complete')}}readyForCompletion=true;}
watch(()=>JSON.stringify([active.value.map(({t})=>t.id),p.sessions.map(s=>s.id),history.value.slice(0,historyLimit.value).map(t=>[t.id,t.status])]),updateTasksMotion,{flush:'post'});
onMounted(()=>{titleEl.value?.focus({preventScroll:true});updateTasksMotion()});
onBeforeUnmount(()=>disposeMotionContainer(taskBody.value));
</script>
<template>
  <section class="task-stage" data-tasks-surface data-pc-immersive-frame aria-labelledby="task-surface-title" @keydown.esc.stop.prevent="emit('back')">
    <header class="ts-head" data-pc-immersive-top data-pc-glass-reactive data-tauri-drag-region>
      <button type="button" class="ts-icon ts-back" :aria-label="w.back" :title="w.back" @click="emit('back')"><ArrowLeft :size="17" aria-hidden="true"/></button>
      <h1 id="task-surface-title" ref="titleEl" tabindex="-1" data-pc-shared="tasks:label" data-tauri-drag-region>{{w.title}}</h1>
      <span class="ts-summary" data-pc-immersive-secondary data-tauri-drag-region><template v-if="active.length">{{w.activeCount}}: <AnimatedCount :value="active.length" :lang="lang" :duration="180"/></template><template v-if="active.length&&sessions.length"> · </template><template v-if="sessions.length">{{w.gameCount}}: <AnimatedCount :value="sessions.length" :lang="lang" :duration="180"/></template><template v-if="!active.length&&!sessions.length">{{summary}}</template></span>
    </header>
    <div ref="taskBody" class="ts-body" data-pc-immersive-scroll tabindex="0" role="region" :aria-labelledby="'task-surface-title'">
      <section v-if="active.length" class="ts-group" aria-labelledby="ts-operations">
        <h2 id="ts-operations">{{w.active}}</h2>
        <div v-for="{t,meter} in active" :key="t.id"  :data-motion-key="'task:'+t.id" class="ts-row" data-task-operation>
          <div class="ts-mark"><img v-if="t.iconUrl" :src="t.iconUrl" alt=""><ArrowDownToLine v-else :size="16" aria-hidden="true"/></div>
          <div class="ts-name"><strong>{{t.title}}</strong><span>{{t.cancelled?w.cancelling:t.paused?w.paused:t.subtitle||w.busy}}</span>
            <template v-if="meter"><ProgressBar :done="meter.done" :total="meter.total" :label="t.title"/><span class="ts-meter-copy"><AnimatedCount :exact-formatter="meter.bytes?exactBytes:undefined" :value="meter.done" :formatter="meter.bytes?((value,target)=>formatTransferCount(value,target,lang)):undefined" :format-key="meter.bytes?byteUnitKey(meter.done,lang):lang" :reset-key="t.id+':'+meter.total+':'+meter.bytes" :lang="lang" :duration="140" progress :disabled="t.paused||t.pending||t.cancelled"/> / {{meter.bytes?formatBytes(meter.total):meter.total}} · <AnimatedCount :value="meter.percent" :reset-key="t.id+':'+meter.total+':'+meter.bytes" :lang="lang" suffix="%" :duration="140" progress :disabled="t.paused||t.pending||t.cancelled"/><template v-if="t.speedBps>0&&!t.paused&&!t.cancelled"> · <AnimatedCount :value="t.speedBps" :reset-key="t.id" :format-key="t.speedBps>=1048576?'MB/s':'KB/s'" :lang="lang" :formatter="formatSpeed" :exact-formatter="(v,l)=>exactBytes(v,l)+(l==='ru'?'/с':'/s')" :duration="120"/></template></span></template>
            <span v-else-if="!t.paused&&!t.cancelled" class="ts-indeterminate" role="progressbar" :aria-label="t.title+' — '+(t.subtitle||w.busy)"><i></i></span>
          </div>
          <div v-if="t.transfer || t.onCancel" class="ts-actions">
            <template v-if="t.transfer">
              <button type="button" class="ts-icon" :title="t.paused?w.resume:w.pause" :aria-label="(t.paused?w.resume:w.pause)+': '+t.title" :disabled="t.pending||t.cancelled" @click="transfer(t,t.paused?'running':'paused')"><component :is="t.paused?Play:Pause" :size="14" aria-hidden="true"/></button>
              <button type="button" class="ts-icon" :title="w.cancel" :aria-label="w.cancel+': '+t.title" :disabled="t.pending||t.cancelled" @click="transfer(t,'cancelled')"><X :size="15" aria-hidden="true"/></button>
            </template>
            <button v-else-if="t.onCancel" type="button" class="ts-icon" :title="w.cancel" :aria-label="w.cancel+': '+t.title" :disabled="t.pending||t.cancelled" @click="cancel(t)"><X :size="15" aria-hidden="true"/></button>
          </div>
        </div>
      </section>
      <section v-if="sessions.length" class="ts-group" aria-labelledby="ts-games">
        <h2 id="ts-games">{{w.games}}</h2>
        <div v-for="s in sessions" :key="s.id" :data-motion-key="'session:'+s.id" class="ts-row" data-task-session>
          <div class="ts-mark"><img v-if="s.iconUrl" :src="s.iconUrl" alt=""><Gamepad2 v-else :size="17" aria-hidden="true"/></div>
          <div class="ts-name"><strong>{{s.name}}</strong><span>{{s.detail}}</span><template v-if="s.progress"><ProgressBar :done="s.progress.done" :total="s.progress.total" :label="s.name"/><span>{{s.progressLabel}} · <AnimatedCount :value="s.progress.percent" :reset-key="s.id+':'+s.progressLabel+':'+s.progress.total+':'+s.progress.bytes" :lang="lang" suffix="%" :duration="140" progress :disabled="s.stopping"/></span></template></div>
          <div v-if="s.canControl" class="ts-actions">
            <button type="button" class="ts-button" :aria-label="w.logs+': '+s.name" @click="emit('logs',s.id)"><FileText :size="14" aria-hidden="true"/><span>{{w.logs}}</span></button>
            <button type="button" class="ts-icon" :disabled="s.stopping" :aria-label="stopText(s)+': '+s.name" :title="stopText(s)" @click="emit('stop',s.id)"><Square :size="13" aria-hidden="true"/></button>
          </div>
        </div>
      </section>
      <div v-if="!active.length&&!sessions.length&&!history.length" class="ts-empty"><div class="ts-empty-mark"><ListChecks :size="24" aria-hidden="true"/></div><strong>{{w.empty}}</strong><p>{{w.hint}}</p></div>
      <details v-if="history.length" class="ts-history" :open="!active.length&&!sessions.length"><summary><ChevronRight :size="13" aria-hidden="true"/><span>{{w.history}}</span><span class="ts-history-count"><AnimatedCount roll :reserve-digits="2" :value="history.length" :lang="lang" :duration="180"/></span></summary>
        <div class="ts-history-meta"><span>{{w.session}}</span><button v-if="completed" type="button" class="ts-link" @click="emit('clear-done')">{{w.clear}}</button></div>
        <div v-for="t in history.slice(0,historyLimit)" :key="t.id"  :data-motion-key="'task:'+t.id" class="ts-row" data-task-history>
          <div class="ts-mark" :class="{'ts-issue':t.status==='error','ts-complete':t.status==='done'}"><component :is="t.status==='error'?CircleAlert:CircleCheck" :size="16" aria-hidden="true"/></div>
          <div class="ts-name"><strong>{{t.title}}</strong><span class="ts-history-detail">{{t.session?resultLabel(t.session,ru):t.status==='error'?(t.error||w.error):t.fileResult?t.subtitle:w.done}}</span><span v-if="t.session">{{new Date(t.session.ended).toLocaleTimeString(lang)}} · {{ru?'Предупреждения':'Warnings'}} {{t.session.warnings}}</span><TechnicalDetails v-if="t.status==='error'&&t.errorDetail" :detail="t.errorDetail" :lang="lang" @copy="detail=>emit('copy-detail',detail)"/></div>
          <div class="ts-actions">
          <button v-if="t.session||t.source" class="ts-button" @click="emit('visit',t)">{{t.session?w.logs:ru?'Открыть':'Open'}}</button>
          <button type="button" class="ts-icon" :aria-label="w.dismiss+': '+t.title" :title="w.dismiss" @click="emit('dismiss',t.id)"><X :size="14" aria-hidden="true"/></button></div>
        </div>
        <button v-if="history.length>historyLimit" type="button" class="ts-button ts-more" @click="historyLimit+=25">{{w.more}}</button>
      </details>
    </div>
  </section>
</template>
