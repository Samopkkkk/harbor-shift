// Challenge and replay links live entirely in the URL hash, e.g. #L3-1938~6652a88...
// Level + seed pick the chart; everything after "~" is the action log.

import { LEVELS } from './levels.js';

// Leave room for zero-turn cargo moves while keeping replay links short.
export const MAX_ACTIONS = 1500;
const ACTIONS = /^[24568xa-zA-Z]*$/;

export function encodeHash({ level, seed, actions = [] }) {
  return `#L${level}-${seed}` + (actions.length ? `~${actions.join('')}` : '');
}

export function decodeHash(hash) {
  if (typeof hash !== 'string' || hash.length > MAX_ACTIONS + 16) return null;
  const m = /^#?L(\d{1,2})-(\d{1,10})(?:~(.*))?$/.exec(hash || '');
  if (!m) return null;
  const level = Number(m[1]),
    seed = Number(m[2]),
    log = m[3] ?? '';
  if (log.length > MAX_ACTIONS || level >= LEVELS.length || seed > 0xffffffff || !ACTIONS.test(log))
    return null;
  return { level, seed, actions: [...log] };
}
