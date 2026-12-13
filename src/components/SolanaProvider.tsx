"use client";

import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { ConnectionProvider, useWallet, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { clusterApiUrl } from "@solana/web3.js";
import { useCallback, useMemo, type ReactNode } from "react";

import "@solana/wallet-adapter-react-ui/styles.css";

export interface SolanaProviderProps {
  children: ReactNode;
  /** Public browser RPC URL, such as https://api.devnet.solana.com. */
  endpoint?: string;
  autoConnect?: boolean;
}

export function SolanaProvider({ children, endpoint, autoConnect = false }: SolanaProviderProps) {
  const rpcUrl = endpoint?.trim() || process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || clusterApiUrl("mainnet-beta");
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);

  return (
    <ConnectionProvider endpoint={rpcUrl}>
      <WalletProvider wallets={wallets} autoConnect={autoConnect}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export type SignMessageResult =
  | { status: "signed"; address: string; signatureBase64: string }
  | { status: "guest"; reason: "not-connected" | "unsupported" }
  | { status: "failed"; message: string };

export function useOffchainSignMessage() {
  const { connected, publicKey, signMessage } = useWallet();

  const sign = useCallback(
    async (message: string | Uint8Array): Promise<SignMessageResult> => {
      if (!connected || !publicKey) return { status: "guest", reason: "not-connected" };
      if (!signMessage) return { status: "guest", reason: "unsupported" };

      try {
        const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
        const signature = await signMessage(bytes);
        return {
          status: "signed",
          address: publicKey.toBase58(),
          signatureBase64: btoa(String.fromCharCode(...signature)),
        };
      } catch {
        return { status: "failed", message: "The wallet did not sign the message. You can continue as a guest." };
      }
    },
    [connected, publicKey, signMessage],
  );

  return { canSign: connected && Boolean(publicKey && signMessage), signMessage: sign };
}
