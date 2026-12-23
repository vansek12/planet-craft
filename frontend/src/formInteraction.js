import {ignoreCommandKey} from './commandSearch.js'
// Owner state rather than a remembered open flag decides whether the version
// selector can consume a keyboard event after Back/Cancel/mode changes.
export function versionPickerOwned(kind,{createOpen=false,createStep='',installMode=''}={}){
 return kind==='create'?createOpen&&createStep==='custom':kind==='install'&&installMode==='new'
}
export function canSubmitCreateName(event,owner){
 return event?.key==='Enter'&&versionPickerOwned('create',owner)&&!ignoreCommandKey(event)&&!event?.repeat&&
  !event?.altKey&&!event?.ctrlKey&&!event?.metaKey&&!event?.shiftKey
}
