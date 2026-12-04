/*
  Slows password guessing: after 5 wrong passwords for one email from one address (or 30 from
  one address in total) within 15 minutes, sign-in is refused until the window passes.
  In memory: fine for this single-instance demo; a multi-instance deploy would need a shared store.
*/
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { perEmail: 5, perIp: 30 };
const failures = new Map(); // key -> { count, first }

const keys = (req) => {
  const email = String((req.body && req.body.email) || "").trim().toLowerCase();
  return [[`${req.ip}|${email}`, LIMITS.perEmail], [`${req.ip}`, LIMITS.perIp]];
};
const live = (entry) => entry && Date.now() - entry.first < WINDOW_MS;

/** True when this address (and email) has failed too often recently. */
function tooManyAttempts(req) {
  return keys(req).some(([key, max]) => {
    const entry = failures.get(key);
    return live(entry) && entry.count >= max;
  });
}

function recordFailure(req) {
  if (failures.size > 50000) failures.clear(); // bound memory under a flood
  for (const [key] of keys(req)) {
    const entry = failures.get(key);
    if (live(entry)) entry.count++;
    else failures.set(key, { count: 1, first: Date.now() });
  }
}

/** A correct password clears this email's count (the per-address count keeps running). */
function recordSuccess(req) {
  failures.delete(keys(req)[0][0]);
}

module.exports = { tooManyAttempts, recordFailure, recordSuccess, WINDOW_MS, LIMITS };
