// What someone has typed, kept outside the form (#231). When the window crosses from two panels to one
// column the form moves to another place on the page, and React builds it again; its answers are here,
// so it comes back as it was. Subscribers hear every change, so a save that finishes after the move
// still clears the form on show. In memory only: nothing is stored.

export function createKept() {
  const values = new Map();
  const listeners = new Map();
  return {
    get(key, initial) {
      if (!values.has(key)) values.set(key, typeof initial === 'function' ? initial() : initial);
      return values.get(key);
    },
    set(key, next) {
      const value = typeof next === 'function' ? next(values.get(key)) : next;
      if (values.has(key) && Object.is(values.get(key), value)) return;
      values.set(key, value);
      for (const fn of listeners.get(key) ?? []) fn(value);
    },
    subscribe(key, fn) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(fn);
      return () => {
        listeners.get(key)?.delete(fn);
        if (!listeners.get(key)?.size) listeners.delete(key);
      };
    },
    /** Drop everything under a prefix: a closed form, with the photos picked in it. */
    forget(prefix) {
      for (const key of values.keys()) if (key.startsWith(prefix)) values.delete(key);
    },
  };
}
