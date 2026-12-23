// Read-only views of real launcher state. A task may report bytes OR units; never
// combine those denominators or count game preparation separately from its session.
const nonNegative = n => Number.isFinite(n) ? Math.max(0, n) : 0;
export function taskMeasure(task) {
  const bytes = nonNegative(task?.bytesTotal), units = nonNegative(task?.total);
  if (!bytes && !units) return null;
  const total = bytes || units, done = Math.min(total, nonNegative(bytes ? task.bytesDone : task.done));
  return { done, total, bytes: Boolean(bytes), percent: Math.min(100, Math.floor(done * 100 / total)) };
}
export function taskSessions(instances, launches, progress, phaseLabel, progressLabel) {
  const byId = new Map(instances.map(i => [i.id, i]));
  return Object.entries(launches).filter(([,l]) => l).map(([id,l]) => {
    const inst = byId.get(id);
    const owned = progress && !progress.task_id && progress.id === id && progress.operation === l.operation && progress.stage !== 'done';
    const meter = owned ? taskMeasure({ ...progress, bytesTotal: progress.bytes_total, bytesDone: progress.bytes_done }) : null;
    return { id, name: inst?.name || id, iconUrl: inst?.iconUrl || '', detail: phaseLabel(id),
      phase: l.phase, stopping: l.stopped || l.phase === 'stopping', canControl: Boolean(inst),
      progress: meter, progressLabel: owned ? progressLabel : '' };
  });
}
export function taskSummary(tasks, sessions) {
  const active = tasks.filter(t => t.status === 'active');
  const operations = active.length, count = operations + sessions.length;
  const meter = count === 1 ? (operations ? taskMeasure(active[0]) : sessions[0].progress) : null;
  return { count, operations, sessions: sessions.length, issues: tasks.filter(t => t.status === 'error').length,
    percent: meter?.percent ?? null };
}
