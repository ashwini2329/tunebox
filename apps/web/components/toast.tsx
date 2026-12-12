'use client';

import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';

const ToastContext = createContext<(message: string) => void>(() => undefined);

/** A short message that floats up and goes away by itself. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const [shown, setShown] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    setShown((n) => n + 1);
    timer.current = setTimeout(() => setMessage(''), 2600);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toast-zone" role="status" aria-live="polite">
        {message && (
          <div key={shown} className="toast">
            {message}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
