"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, createConfig, http } from "wagmi";
import { celo } from "wagmi/chains";
import { injected } from "wagmi/connectors/injected";

function makeWagmiConfig() {
  return createConfig({
    chains: [celo],
    connectors: [injected()],
    transports: {
      [celo.id]: http(
        process.env.NEXT_PUBLIC_CELO_RPC_URL || "https://forno.celo.org",
      ),
    },
    ssr: true,
  });
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 },
        },
      }),
  );
  const [wagmiConfig] = useState(makeWagmiConfig);
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
