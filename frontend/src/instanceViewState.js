// UI state is local to this renderer session. It never contains log output
// or file contents and is never serialized into launcher preferences.
const states = new Map(), limit = 48;
export function recallView(key) { return key ? states.get(key) || {} : {}; }
export function rememberView(key, state) {
  if (!key) return;
  states.delete(key);
  states.set(key, state);
  if (states.size > limit) states.delete(states.keys().next().value);
}
