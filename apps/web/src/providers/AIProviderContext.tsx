"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

type AIProviderContextValue = {
  provider: string;
  available: boolean;
};

const AIProviderContext = createContext<AIProviderContextValue>({
  provider: "server-copilot",
  available: true,
});

export function AIProviderContextProvider({
  children,
}: {
  children: ReactNode;
}) {
  const value = useMemo<AIProviderContextValue>(
    () => ({
      provider: "server-copilot",
      available: true,
    }),
    [],
  );

  return (
    <AIProviderContext.Provider value={value}>
      {children}
    </AIProviderContext.Provider>
  );
}

export function useAIProvider(): AIProviderContextValue {
  return useContext(AIProviderContext);
}
