import { useEffect, useState } from 'react';

/** How long another tab may take to let go of a project before the user is told. A refresh takes a moment too. */
export const RELEASE_DELAY_MS = 1000;

/**
 * True while another tab has this project open. Each tab holds a browser lock
 * on its project; a second one waits for it, and gets it when the first closes.
 */
export function useOpenElsewhere(id: string, locks: Pick<LockManager, 'request'> | undefined = globalThis.navigator?.locks): boolean {
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    if (!locks) return;
    const waiting = new AbortController();
    let release = () => {};
    const timer = setTimeout(() => setElsewhere(true), RELEASE_DELAY_MS);
    locks
      .request(`looproom:project:${id}`, { signal: waiting.signal }, () => {
        if (waiting.signal.aborted) return;
        clearTimeout(timer);
        setElsewhere(false);
        return new Promise<void>((resolve) => (release = resolve));
      })
      .catch(() => clearTimeout(timer)); // no longer waiting, or locks aren't allowed here
    return () => {
      clearTimeout(timer);
      setElsewhere(false);
      waiting.abort();
      release();
    };
  }, [id, locks]);
  return elsewhere;
}
