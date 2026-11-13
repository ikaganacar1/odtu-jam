// Only the interval and Date.now APIs used by the server are simulated.
// Keeping cancellation explicit avoids MockTimers differences between Node 20 and 24.
module.exports = function useClock(t, { date = false } = {}) {
  let now = 1000000;
  let nextId = 1;
  const intervals = new Map();
  t.mock.method(globalThis, 'setInterval', (callback, delay, ...args) => {
    const id = nextId++;
    intervals.set(id, { callback, delay, args, next: now + delay });
    return id;
  });
  t.mock.method(globalThis, 'clearInterval', (id) => intervals.delete(id));
  if (date) t.mock.method(Date, 'now', () => now);

  return {
    tick(ms) {
      const target = now + ms;
      while (true) {
        let due = null;
        for (const interval of intervals.values()) {
          if (interval.next <= target && (!due || interval.next < due.next)) due = interval;
        }
        if (!due) break;
        now = due.next;
        due.next += due.delay;
        due.callback(...due.args);
      }
      now = target;
    },
  };
};
