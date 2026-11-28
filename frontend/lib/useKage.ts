"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createKageClient } from "./kage";
import type {
  CreateMandateInput,
  KageState,
  PlannedAction,
  Receipt,
} from "./types";

export function useKage() {
  const client = useMemo(() => createKageClient(), []);
  const [state, setState] = useState<KageState | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;

    client
      .getState()
      .then((initial) => {
        if (!active) return;
        setState(initial);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const unsub = client.subscribe((next) => {
      if (active) setState(next);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [client]);

  useEffect(() => {
    if (!state || state.mode !== "live") return;
    const id = setInterval(() => {
      client
        .getState()
        .then((next) => setState(next))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(id);
  }, [client, state?.mode]);

  const hasPendingBatch = Boolean(
    state?.batches.some((b) => b.status === "pending")
  );

  useEffect(() => {
    if (!hasPendingBatch) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [hasPendingBatch]);

  const createMandate = useCallback(
    (input: CreateMandateInput) => client.createMandate(input),
    [client]
  );

  const revokeMandate = useCallback(
    (id: string) => client.revokeMandate(id),
    [client]
  );

  const planTask = useCallback(
    (text: string): Promise<PlannedAction[]> => client.planTask(text),
    [client]
  );

  const sendTask = useCallback(
    (text: string) => client.sendTask(text),
    [client]
  );

  const verifyReceipt = useCallback(
    (taskRef: string): Promise<Receipt> => client.verifyReceipt(taskRef),
    [client]
  );

  const connectWallet = useCallback(async () => {
    if (client.connectWallet) {
      await client.connectWallet();
    }
  }, [client]);

  const runHonestDemo = useCallback(async () => {
    if (client.runHonestDemo) {
      await client.runHonestDemo();
    }
  }, [client]);

  const runAttackDemo = useCallback(async () => {
    if (client.runAttackDemo) {
      await client.runAttackDemo();
    }
  }, [client]);

  const resetDemo = useCallback(async () => {
    if (client.resetDemo) {
      await client.resetDemo();
    }
  }, [client]);

  return {
    state,
    loading,
    now,
    createMandate,
    revokeMandate,
    planTask,
    sendTask,
    verifyReceipt,
    connectWallet,
    runHonestDemo,
    runAttackDemo,
    resetDemo,
  };
}
