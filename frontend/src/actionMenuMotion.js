// App-specific Vue/WAAPI port of the React Bits Staggered Menu choreography
// (David Haz; notice: /third-party/react-bits-LICENSE.txt). Its two planes
// enter before the real panel; whole labels rise from their clipped lines.
// Compact timing, uninterrupted reversal and input policy belong to the launcher.
import { motionAllowed } from './interactionMotion.js'

const enterMs = 250, leaveMs = 152
// Sample the reference power4.out (quintic) and power3.in exit in WAAPI.
const easeOut = 'linear(0, .40951 10%, .67232 20%, .83193 30%, .92224 40%, .96875 50%, .98976 60%, .99757 70%, .99968 80%, 1)'
const exitReversed = 'linear(0, .3439 10%, .5904 20%, .7599 30%, .8704 40%, .9375 50%, .9744 60%, .9919 70%, .9984 80%, 1)'
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
function track(from, to, start, end, ease) {
  return [
    { ...from, offset:0 },
    ...(start ? [{ ...from, offset:start, easing:ease }] : []),
    { ...to, offset:end },
    ...(end < 1 ? [{ ...to, offset:1 }] : [])
  ].map((k,i)=>!start && !i ? { ...k,easing:ease } : k)
}

export function createActionMenuMotion() {
  let active, handoff
  const stop = (rec, carry = false) => {
    if (!rec || active !== rec) return
    const t = rec.animations[0]?.currentTime
    handoff = carry && t != null ? { time:clamp(Number(t), 0, rec.duration), family:rec.family, duration:rec.duration, reverse:rec.reverse, at:rec.clock(), side:rec.side } : null
    active = null
    rec.dispose.forEach(fn => fn())
    for (const a of rec.animations) a.cancel()
    rec.el.removeAttribute('data-action-stagger')
    rec.el.removeAttribute('data-action-sequence')
    rec.resolve()
  }
  return {
    cancel(el) { if (active?.el === el && el) stop(active, true) },
    play(el, anchor, reverse = false) {
      if (active) stop(active, true)
      const doc = el.ownerDocument, win = doc.defaultView
      const valid = () => motionAllowed(el) && doc.documentElement.dataset.effectsPaused !== 'true'
        && doc.documentElement.dataset.pcStaggeredMenuEnabled !== 'false'
        && !win.matchMedia?.('(forced-colors: active)')?.matches
      const clock = () => win.performance.now()
      const prev = handoff; handoff = null
      if (!el.animate || !valid()) return
      const related = prev && prev.reverse !== reverse && clock() - prev.at < 100
      const family = related ? prev.family : reverse ? 'exit' : 'entry'
      const speed=clamp(Number(doc.documentElement.dataset.pcEffectSpeed||doc.documentElement.style.getPropertyValue('--pc-effect-speed'))||1,.5,1.5)
      const intensity=clamp(Number(doc.documentElement.dataset.pcEffectIntensity||doc.documentElement.style.getPropertyValue('--pc-effect-intensity'))||1,.5,1.5)
      const duration = related ? prev.duration : Math.round((family==='exit' ? leaveMs : enterMs)/speed)
      const start = related ? prev.time : reverse ? duration : 0
      if ((!reverse && start >= duration) || (reverse && start <= 0)) return
      const box = el.getBoundingClientRect(), trigger = anchor?.isConnected && anchor.getBoundingClientRect()
      if (!box.width || !box.height) return
      const side = related ? prev.side : trigger ? trigger.left + trigger.width / 2 >= box.left + box.width / 2 : true
      let resolve
      const finished = new Promise(done => { resolve = done })
      const rec = { el, side, reverse, family, duration, clock, resolve, animations:[], dispose:[] }; active = rec
      const css=win.getComputedStyle(el), radius=css.borderTopLeftRadius || '12px'
      const face=el.querySelector('.pc-action-face')
      if (!face) { stop(rec); return }
      // The exact menu theme remains the backing material. Only whilst moving,
      // the leading live face carries a second coat above the two tinted sheets.
      face.style.setProperty('--pc-action-face',css.backgroundColor)
      rec.dispose.push(()=>face.style.removeProperty('--pc-action-face'))
      el.dataset.actionStagger = side ? 'right' : 'left'
      el.dataset.actionSequence = family
      const add = (node, frames) => {
        if (!node) return
        const a = node.animate(frames, { duration, fill:'both', easing:'linear' })
        rec.animations.push(a)
        a.playbackRate = reverse ? (family === 'entry' ? -1.35 : -1) : 1
        a.currentTime = start
        a.play()
      }
      try {
        const hiddenEdge=side?`inset(0 0 0 100% round ${radius})`:`inset(0 100% 0 0 round ${radius})`
        const visibleEdge=`inset(0 round ${radius})`, withShadow=`inset(-48px round ${radius})`
        const off={transform:`translateX(${side?100:-100}%)`}, home={transform:'translateX(0%)'}
        // The clipped stage prevents translated planes from overflowing the
        // small popup. Geometry and actual moving material share a leading edge.
        const supportsLinear=win.CSS?.supports('animation-timing-function',easeOut)
        const ease=supportsLinear?(family==='exit'?exitReversed:easeOut):'cubic-bezier(.19,1,.22,1)'
        if (family==='exit') {
          // A settled menu returns as ONE panel. Original close is not the
          // long list of backwards entrances (the controls remain visible).
          add(el,[{clipPath:hiddenEdge,offset:0,easing:ease},{clipPath:visibleEdge,offset:.87},{clipPath:withShadow}])
          add(face,track(off,home,0,1,ease))
        } else {
          add(el,[{clipPath:hiddenEdge,offset:0,easing:ease},{clipPath:visibleEdge,offset:.40},
            {clipPath:visibleEdge,offset:.63},{clipPath:withShadow,offset:.86},{clipPath:withShadow}])
          const sheets=el.querySelectorAll('.pc-action-sheets > i')
          for(const [i,sheet] of Array.from(sheets).entries()) {
            const at=i*.056
            add(sheet,track(off,home,at,at+.40,ease))
          }
          // .07/.08 beats between the two prelayers and the real panel;
          // panel motion takes .65 to the prelayers' .5, as in the source.
          add(face,track(off,home,.12,.64,ease))
          const coats=el.querySelector('.pc-action-sheets')
          if(coats) add(coats,[{opacity:1,offset:0},{opacity:1,offset:.57},{opacity:0,offset:.80},{opacity:0}])
          // Fade the temporary face coat too; the native glass/solid surface
          // then shows through without a material jump when the effects clear.
          const paint=face.querySelector('.pc-action-coat')
          if(paint) add(paint,[{opacity:1,offset:0},{opacity:1,offset:.62},{opacity:0,offset:.85},{opacity:0}])
          const list=el.querySelector('.cmd-actions-list'), limits=list?.getBoundingClientRect()
          if(limits){
            let i=0
            for(const label of list.querySelectorAll('.pc-action-label')){
              if(i===8)break
              const r=label.getBoundingClientRect()
              if(r.bottom<=limits.top || r.top>=limits.bottom) continue
              // Whole label as one object, clipped by its own line. No
              // letter splitting, scale, blur, icon spin or layout animation.
              const at=.198+i++*.046
              add(label,track({transform:'translateY('+Math.max(100,140*intensity)+'%) rotate('+(10*intensity)+'deg)'},{transform:'translateY(0%) rotate(0deg)'},at,at+.475,ease))
            }
          }
        }
        const settle = () => stop(rec)
        const policy = () => { if (!valid()) settle() }
        const listen = (target, name, fn, capture=false) => {
          target?.addEventListener?.(name,fn,capture)
          rec.dispose.push(()=>target?.removeEventListener?.(name,fn,capture))
        }
        if (!reverse) {
          // Typed queries, navigation and clicks are immediate, even midway in.
          for (const type of ['input','wheel']) listen(el,type,settle,true)
          listen(el,'keydown', e => {
            if (!['Escape','Tab','Alt','Control','Meta','Shift'].includes(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey) settle()
          },true)
        }
        listen(doc,'visibilitychange',policy)
        for (const query of ['(prefers-reduced-motion: reduce)','(forced-colors: active)']) listen(win.matchMedia?.(query),'change',policy)
        if (win.MutationObserver) {
          const observer = new win.MutationObserver(changes=>{
            if(changes.some(c=>['data-theme','data-transparency'].includes(c.attributeName))) settle()
            else policy()
          })
          observer.observe(doc.documentElement,{ attributes:true, attributeFilter:['data-motion','data-paused','data-effects-paused','data-theme','data-transparency','data-pc-staggered-menu-enabled'] })
          rec.dispose.push(()=>observer.disconnect())
        }
        Promise.all(rec.animations.map(a => a.finished)).then(settle,settle)
      } catch {
        // WAAPI / shape interpolation is a progressive enhancement. Restore all
        // live controls and release the Vue transition if this host lacks it.
        stop(rec)
      }
      return { finished }
    }
  }
}
