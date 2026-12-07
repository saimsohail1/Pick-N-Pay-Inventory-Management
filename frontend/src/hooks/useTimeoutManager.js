import { useRef, useEffect } from 'react';

/**
 * Custom hook to manage timeouts and prevent memory leaks
 * Automatically clears all timeouts when component unmounts.
 * Fired timer IDs are dropped from the ref so SalesPage-long sessions
 * do not accumulate an unbounded list of completed timeout handles.
 */
export const useTimeoutManager = () => {
  const timeouts = useRef([]);

  const addTimeout = (callback, delay) => {
    const id = setTimeout(() => {
      timeouts.current = timeouts.current.filter(timeoutId => timeoutId !== id);
      callback();
    }, delay);
    timeouts.current.push(id);
    return id;
  };

  const clearManagedTimeout = (id) => {
    if (id) {
      window.clearTimeout(id);
      timeouts.current = timeouts.current.filter(timeoutId => timeoutId !== id);
    }
  };

  const clearAllTimeouts = () => {
    timeouts.current.forEach((id) => window.clearTimeout(id));
    timeouts.current = [];
  };

  // Cleanup all timeouts on unmount
  useEffect(() => {
    return () => {
      clearAllTimeouts();
    };
  }, []);

  return {
    addTimeout,
    clearAllTimeouts,
    clearTimeout: clearManagedTimeout
  };
};
