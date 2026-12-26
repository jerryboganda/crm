import { watchHealth } from '../src/care';

let clock = Date.now();

/** The watch keeps the time of its last round and never looks back, so all specs in one process share this clock. */
export const lookAtHealth = () => watchHealth((clock += 600_000));
