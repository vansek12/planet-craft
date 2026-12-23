// The main view stays mounted while Settings occupies the same native window.
// Keep only ephemeral focus/scroll coordinates (never field values or persisted data).
export function captureSettingsSession(root,doc=root?.ownerDocument) {
 if(!root||!doc)return null
 const active=doc.activeElement
 const eligible=el=>!!(el&&root.contains(el)&&el.isConnected&&el.getClientRects().length&&!el.closest('.modal-back,.cmd-action-panel,.pc-app-menu,.navbar,[inert]'))
 const target=eligible(active)?active:[...root.querySelectorAll('.cmd-head input,.lib-search,.friends-search,.cat-query,[data-instance-header] button')].find(eligible)||null
 let caret=null
 try{if(target&&typeof target.selectionStart==='number')caret={start:target.selectionStart,end:target.selectionEnd,direction:target.selectionDirection}}catch{}
 const scroll=[...root.querySelectorAll('.viewport,.cmd-results,.lib-master,.lib-detail,.ws-master,.ws-detail,.cat-scroll,.project-body,.friends-list,.ts-body')].filter(el=>el.getClientRects().length).map(el=>({el,top:el.scrollTop,left:el.scrollLeft}))
 return {target,caret,scroll}
}
export function restoreSettingsSession(snapshot,{focus=true}={}) {
 if(!snapshot)return false
 for(const {el,top,left} of snapshot.scroll||[])if(el.isConnected&&el.getClientRects().length){if(typeof el.scrollTo==='function')el.scrollTo({top,left,behavior:'instant'});else{el.scrollTop=top;el.scrollLeft=left}}
 const el=snapshot.target
 if(!focus||!el?.isConnected||!el.getClientRects().length||el.closest('[inert]'))return false
 el.focus({preventScroll:true})
 if(snapshot.caret)try{el.setSelectionRange(snapshot.caret.start,snapshot.caret.end,snapshot.caret.direction||'none')}catch{}
 return true
}
