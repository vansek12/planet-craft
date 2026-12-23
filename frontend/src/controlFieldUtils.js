// Native numeric inputs may retain invalid text when canonical state does not
// change. Commit only finite values and always restore the actual state.
export function commitNumericPreference(input,settings,key,normalize){
 const number=input?.valueAsNumber
 if(Number.isFinite(number))settings[key]=normalize(number)
 if(input)input.value=String(settings[key])
 return settings[key]
}

// Native input composition and modified shortcuts belong to the editor/OS.
export const composingKey=e=>!!(e?.isComposing||e?.keyCode===229||e?.key==='Process')
export const plainControlKey=e=>!e.defaultPrevented&&!composingKey(e)&&!e.altKey&&!e.ctrlKey&&!e.metaKey
