<script setup>
import {LibraryBig,Compass,PackagePlus,SlidersHorizontal,UserRound,Activity,Boxes,File,Search,Home,Import,Info,RefreshCw,FolderOpen,Maximize2,SquareTerminal,Ellipsis} from 'lucide-vue-next'
import HomeCommandIcon from './HomeCommandIcon.vue'
import {homeKeys} from './launcherHome.js'
defineProps({row:{type:Object,required:true},preview:Boolean})
const icons={create:PackagePlus,library:LibraryBig,catalog:Compass,settings:SlidersHorizontal,friends:UserRound,operations:Activity,instance:Boxes,project:Boxes,setting:SlidersHorizontal,file:File,home:Home,import:Import,account:UserRound,workspace:SquareTerminal,about:Info,'check-update':RefreshCw,'data-folder':FolderOpen,maximize:Maximize2,actions:Ellipsis}
const colors={create:'#238968',library:'#4574ad',catalog:'#b37536',settings:'#69697b',friends:'#8463a0',operations:'#438395',instance:'#547368',project:'#3b7c61',file:'#667c94',setting:'#706a85'}
</script>
<template>
 <HomeCommandIcon v-if="row.kind==='command'&&homeKeys[row.target]" :name="row.target"/>
 <img v-else-if="row.b?.icon" :src="row.b.icon" alt="" class="cmd-tile" :data-pc-shared="preview?undefined:'instance:'+row.b.id+':icon'"/>
 <HomeCommandIcon v-else-if="row.b" name="instance" :color="row.b.color" :data-pc-shared="preview?undefined:'instance:'+row.b.id+':icon'"/>
 <span v-else class="cmd-tile cmd-glyph" :style="{'--tile':colors[row.icon||row.target]||'#768594'}" aria-hidden="true"><component :is="icons[row.icon||row.target]||Search" :size="15" :stroke-width="1.85"/></span>
</template>