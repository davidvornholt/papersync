'use client';
import { createContext, useContext } from 'react';
export type ToastType = 'success' | 'error' | 'info' | 'warning';

export type Toast = {
  readonly id: string;
  readonly message: string;
  readonly type: ToastType;
  readonly duration?: number;
};

type ToastContextType = {
  readonly addToast: (
    message: string,
    type?: ToastType,
    duration?: number,
  ) => void;
};

export const ToastContext = createContext<ToastContextType | null>(null);
const fallbackToastContext: ToastContextType = {
  addToast: () => undefined,
};

export const useToast = (): ToastContextType => {
  const context = useContext(ToastContext);
  return context ?? fallbackToastContext;
};
