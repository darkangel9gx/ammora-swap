"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { useState, useEffect } from "react";
import {
  giwaSepoliaAutoRouteDeployment,
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  verifyAmmoraV4CoreAtBlock,
  AmmoraDataApiClient,
  AmmoraV4LaunchCurveClient,
} from "@ammora-protocol/sdk";
import { parseEther, erc20Abi } from "viem";

const dataApi = new AmmoraDataApiClient("https://ammora-giwa-sepolia-data.fly.dev");

export default function Home() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();

  const [mode, setMode] = useState<"swap" | "create">("swap");
  const [configId, setConfigId] = useState("10");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [createStatus, setCreateStatus] = useState("");

  const [launches, setLaunches] = useState<any[]>([]);
  const [current, setCurrent] = useState<any>(null);
  const [amount, setAmount] = useState("0.01");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quote, setQuote] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    dataApi.getLaunches({ chainId: BigInt(91342) })
      .then((res) => setLaunches(res.items || []))
      .catch(console.error);
  }, []);

  async function handleCreate() {
    if (!publicClient || !walletClient || !address || !name || !symbol) return;
    setCreateStatus("Creating...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();

      await verifyAmmoraV4CoreAtBlock(publicClient as any, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      }, block);

      const entry = await getAmmoraV4ConfigAtBlock(
        publicClient as any,
        contracts.configRegistry,
        BigInt(configId),
        block
      );

      if (!entry.enabled) throw new Error("Config disabled");

      const tx = buildCreateAmmoraV4Launch({
        name,
        symbol,
        metadataURI: "https://example.com/meta.json",
        creatorMetadataURI: "https://example.com/meta.json",
        tokenDecimals: entry.config.tokenDecimals,
      }, BigInt(configId), entry.config.poolCreationFee);

      const hash = await walletClient.sendTransaction({
        to: contracts.factory,
        data: tx.data,
        value: tx.value ?? 0n,
      });

      setCreateStatus(`Sent: ${hash.slice(0, 10)}...`);
      setName("");
      setSymbol("");
    } catch (e: any) {
      setCreateStatus("Error: " + (e.shortMessage || e.message));
    }
  }

  async function handleQuote() {
    if (!publicClient || !current?.curve) return;
    setQuote("...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, current.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = side === "buy" ? parseEther(amount) : BigInt(amount);
      const q = await client.quoteExactInputAtBlock(amountIn, side === "sell", block);

      setQuote(
        side === "buy"
          ? `${q.amountOut.toString()} tokens`
          : `${(Number(q.amountOut) / 1e18).toFixed(6)} ETH`
      );
    } catch {
      setQuote("Error");
    }
  }

  async function handleSwap() {
    if (!publicClient || !walletClient || !address || !current?.curve) return;
    setStatus("Sending...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, current.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = side === "buy" ? parseEther(amount) : BigInt(amount);

      if (side === "sell") {
        const state = await client.getStateAtBlock(await publicClient.getBlockNumber());
        const token = state.baseToken as `0x${string}`;

        const allowance = await publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, current.curve],
        });

        if (allowance < amountIn) {
          const approveHash = await walletClient.writeContract({
            address: token,
            abi: erc20Abi,
            functionName: "approve",
            args: [current.curve, amountIn],
          });
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
      }

      const plan = await client.planSwapExactInput({
        includedAmountIn: amountIn,
        baseForQuote: side === "sell",
        allowPartialFill: false,
        slippageBps: 100,
        recipient: address,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      });

      const hash = await walletClient.sendTransaction({
        to: plan.transaction.to,
        data: plan.transaction.data,
        value: plan.transaction.value ?? 0n,
      });

      setStatus("Sent");
    } catch {
      setStatus("Error");
    }
  }

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: 24 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 32 }}>
        <h1 style={{ margin: 0 }}>Ammora Swap</h1>
        <ConnectButton />
      </header>

      <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
        <button onClick={() => setMode("swap")} style={{ background: mode === "swap" ? "#10b981" : "#333" }}>Swap</button>
        <button onClick={() => setMode("create")} style={{ background: mode === "create" ? "#10b981" : "#333" }}>Create</button>
      </div>

      {mode === "create" && (
        <div className="panel" style={{ maxWidth: 420 }}>
          <h2>Create Token</h2>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" style={{ marginBottom: 12 }} />
          <input value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="Symbol" style={{ marginBottom: 12 }} />
          <input value={configId} onChange={e => setConfigId(e.target.value)} placeholder="Config ID" style={{ marginBottom: 12 }} />
          <button onClick={handleCreate} disabled={!isConnected}>Create</button>
          <p>{createStatus}</p>
        </div>
      )}

      {mode === "swap" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 24 }}>
          <div>
            <h2>Tokens</h2>
            <div style={{ display: "grid", gap: 12 }}>
              {launches.length === 0 && <p>Loading...</p>}
              {launches.map((l: any) => (
                <div
                  key={l.curve}
                  className="panel"
                  onClick={() => setCurrent(l)}
                  style={{
                    cursor: "pointer",
                    border: current?.curve === l.curve ? "1px solid #10b981" : "1px solid #2a2a2a"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{l.name || "Token"}</strong>
                    <span style={{ color: "#888" }}>{l.symbol}</span>
                  </div>
                  <div style={{ fontSize: 13, color: "#666", marginTop: 4 }}>{l.curve.slice(0, 10)}...{l.curve.slice(-6)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            {current ? (
              <>
                <h3>{current.name || "Token"}</h3>
                <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
                  <button onClick={() => setSide("buy")} style={{ flex: 1, background: side === "buy" ? "#10b981" : "#333" }}>Buy</button>
                  <button onClick={() => setSide("sell")} style={{ flex: 1, background: side === "sell" ? "#10b981" : "#333" }}>Sell</button>
                </div>
                <input value={amount} onChange={e => setAmount(e.target.value)} placeholder={side === "buy" ? "0.01 ETH" : "amount"} />
                <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                  <button onClick={handleQuote} style={{ flex: 1 }}>Quote</button>
                  <button onClick={handleSwap} disabled={!isConnected} style={{ flex: 1 }}>Swap</button>
                </div>
                <p>{quote}</p>
                <p style={{ fontSize: 13, color: "#888" }}>{status}</p>
              </>
            ) : (
              <p style={{ color: "#666" }}>Select a token</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
