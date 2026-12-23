// A paint-only, anchor-sided reveal for the existing Actions list. The two
// material fronts move ahead of the labels; row hit targets and icons stay put.
import { motionAllowed } from './interactionMotion.js'

const duration = 242
const curve = 'cubic-bezier(.22,.74,.18,1)'
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const inset = (right, percent) => right ? `inset(0 ${percent}% 0 0)` : `inset(0 0 0 ${percent}%)`

export function createActionMenuMotion() {
  let active, handoff
  const stop = (rec, carry = false) => {
    if (!rec || active !== rec) return
    const t = rec.animations[0]?.currentTime
    handoff = carry && t != null ? { time:clamp(Number(t), 0, duration), reverse:rec.reverse, at:rec.clock(), side:rec.side } : null
    active = null
    rec.dispose.forEach(fn => fn())
    for (const a of rec.animations) a.cancel()
    rec.el.removeAttribute('data-action-stagger')
    rec.resolve()
  }
  return {
    cancel(el) { if (active?.el === el && el) stop(active, true) },
    play(el, anchor, reverse = false) {
      if (active) stop(active, true)
      const doc = el.ownerDocument, win = doc.defaultView
      const valid = () => motionAllowed(el) && doc.documentElement.dataset.effectsPaused !== 'true'
        && !win.matchMedia?.('(forced-colors: active)')?.matches
      const clock = () => win.performance.now()
      const prev = handoff; handoff = null
      if (!el.animate || !valid()) return
      const related = prev && prev.reverse !== reverse && clock() - prev.at < 100
      const start = related ? prev.time : reverse ? duration : 0
      if ((!reverse && start >= duration) || (reverse && start <= 0)) return
      const box = el.getBoundingClientRect(), trigger = anchor?.isConnected && anchor.getBoundingClientRect()
      if (!box.width || !box.height) return
      const side = related ? prev.side : trigger ? trigger.left + trigger.width / 2 >= box.left + box.width / 2 : true
      let resolve
      const finished = new Promise(done => { resolve = done })
      const rec = { el, side, reverse, clock, resolve, animations:[], dispose:[] }; active = rec
      el.dataset.actionStagger = side ? 'right' : 'left'
      const add = (node, frames) => {
        if (!node) return
        const a = node.animate(frames, { duration, fill:'both', easing:'linear' })
        rec.animations.push(a)
        a.playbackRate = reverse ? -1.35 : 1
        a.currentTime = start
        a.play()
      }
      try {
        add(el, [{ maskSize:'0% 100%', offset:0, easing:curve }, { maskSize:'100% 100%', offset:.84 }, { maskSize:'100% 100%' }])
        const sheets = el.querySelectorAll('.pc-action-sheets > i')
        for (let i=0;i<sheets.length;i++) {
          const shift = i ? .045 : .095
          add(sheets[i], [
            { clipPath:inset(side, 0), offset:0 }, { clipPath:inset(side, 0), offset:shift, easing:curve },
            { clipPath:inset(side, 100), offset:.86 + shift }, { clipPath:inset(side, 100) }
          ])
        }
        // Animate a bounded set of visible labels, never whole controls or icons.
        const list = el.querySelector('.cmd-actions-list')
        if (list) {
          const limits = list.getBoundingClientRect()
          let i=0
          for (const label of list.querySelectorAll('.pc-action-label')) {
            if (i===8) break
            const r = label.getBoundingClientRect()
            if (r.bottom < limits.top || r.top > limits.bottom) continue
            const offset = .07 + i++ * .037
            add(label, [
              { opacity:.32, transform:'translateY(4px)', offset:0 },
              { opacity:.32, transform:'translateY(4px)', offset, easing:curve },
              { opacity:1, transform:'none', offset:offset+.61 }, { opacity:1, transform:'none' }
            ])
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
          for (const type of ['input','pointerdown','wheel']) listen(el,type,settle,true)
          listen(el,'keydown', e => {
            if (!['Escape','Tab','Alt','Control','Meta','Shift'].includes(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey) settle()
          },true)
        }
        listen(doc,'visibilitychange',policy)
        for (const query of ['(prefers-reduced-motion: reduce)','(forced-colors: active)']) listen(win.matchMedia?.(query),'change',policy)
        if (win.MutationObserver) {
          const observer = new win.MutationObserver(policy)
          observer.observe(doc.documentElement,{ attributes:true, attributeFilter:['data-motion','data-paused','data-effects-paused'] })
          rec.dispose.push(()=>observer.disconnect())
        }
        Promise.all(rec.animations.map(a => a.finished)).then(settle,settle)
      } catch {
        // WAAPI / mask interpolation is a progressive enhancement. Restore all
        // live controls and release the Vue transition if this host lacks it.
        stop(rec)
      }
      return { finished }
    }
  }
}
