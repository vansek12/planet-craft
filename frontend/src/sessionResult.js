import {levelOf} from './instanceLogs.js'

// Only the native outcome can confirm a failure. Log severity is independent.
export function observeLine(session,line) {
  if (['error','warn'].includes(levelOf(line))) session.warnings++
  if (line.includes('Использую сохранённый файл')) session.cached = true
}
export function finishSession(session, outcome) {
  session.spawned ||= outcome?.started != null
  session.phase = outcome?.phase==='blocked'?'blocked':outcome?.error || outcome?.phase === 'failed' ? 'failed'
    : outcome?.phase === 'exited' ? 'exited' : 'cancelled'
  session.ended = Date.now()
}
export function resultLabel(s, ru) {
  if (!s) return ''
  const text = (a,b) => ru ? a : b
  switch(s.phase) {
    case 'blocked': return text('Нужны зависимости','Dependencies required')
    case 'checking': return text('Проверяем зависимости','Checking dependencies')
    case 'preparing': return s.cached ? text('Используем сохранённые данные','Using cached data') : text('Проверяем файлы игры','Checking game files')
    case 'running': return text('Minecraft запущен','Minecraft is running')
    case 'exited': return text('Игра завершена','Game finished')
    case 'cancelled': return s.spawned ? text('Игра остановлена','Game stopped') : text('Запуск отменён','Launch cancelled')
    case 'failed': return s.spawned ? text('Игра завершилась с ошибкой','Game exited with an error') : text('Minecraft не запустился','Minecraft failed to start')
    default: return ''
  }
}
export function supportText(value) {
  return String(value ?? '')
    .replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi,'[url]')
    .replace(/(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|mnt|var|tmp)\/)[^\r\n"<>]*/gi,'[path]')
    .replace(/((?:authorization|bearer|sessionid|access[_-]?token|refresh[_-]?token|token|password|secret|uuid|user(?:name|id)?|accountid|playerid|instanceid|xuid|clientid|login)["']?[\s:="']+)(?:bearer\s+)?[^\s,;"']+/gi,'$1[hidden]')
    .replace(/\b(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-z0-9_-]{32,}|[\w.+-]+@[\w.-]+\.\w+)\b/gi,'[id]')
}
