"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { ToastViewport } from "@/components/notifications/ToastViewport";

export type NotificationTone = "success" | "warning" | "error" | "info";

export type Notification = {
  id: string;
  title?: string;
  message: string;
  tone: NotificationTone;
  createdAt: string | number;
  durationMs: number;
};

type NotifyInput = {
  title?: string;
  message: string;
  tone?: NotificationTone;
  durationMs?: number;
};

type NotificationContextValue = {
  notifications: Notification[];
  notify: (input: NotifyInput) => string;
  success: (titleOrMessage: string, message?: string) => string;
  error: (titleOrMessage: string, message?: string) => string;
  warning: (titleOrMessage: string, message?: string) => string;
  info: (titleOrMessage: string, message?: string) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const dismiss = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
  }, []);

  const notify = useCallback((input: NotifyInput): string => {
    const id = `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: Notification = {
      id,
      title: input.title,
      message: input.message,
      tone: input.tone ?? "info",
      createdAt: Date.now(),
      durationMs: input.durationMs ?? 4500,
    };
    setNotifications((prev) => [...prev.slice(-4), entry]);
    return id;
  }, []);

  useEffect(() => {
    if (notifications.length === 0) return;
    const timers = notifications.map((item) =>
      setTimeout(() => {
        dismiss(item.id);
      }, item.durationMs),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [notifications, dismiss]);

  const makeHelper = useCallback(
    (tone: NotificationTone) =>
      (titleOrMessage: string, maybeMessage?: string): string => {
        if (maybeMessage !== undefined) {
          return notify({
            title: titleOrMessage,
            message: maybeMessage,
            tone,
          });
        }
        return notify({
          message: titleOrMessage,
          tone,
        });
      },
    [notify],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      notify,
      success: makeHelper("success"),
      error: makeHelper("error"),
      warning: makeHelper("warning"),
      info: makeHelper("info"),
      dismiss,
      clearAll,
    }),
    [notifications, notify, makeHelper, dismiss, clearAll],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <ToastViewport notifications={notifications} onDismiss={dismiss} />
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    return {
      notifications: [],
      notify: () => "",
      success: () => "",
      error: () => "",
      warning: () => "",
      info: () => "",
      dismiss: () => {},
      clearAll: () => {},
    };
  }
  return ctx;
}
