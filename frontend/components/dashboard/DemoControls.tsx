"use client";

import { Button } from "@/components/ui/Button";

export function DemoControls({
  running,
  onHonest,
  onAttack,
  onReset,
}: {
  running: boolean;
  onHonest: () => void;
  onAttack: () => void;
  onReset: () => void;
}) {
  return (
    <div className="demo-controls" aria-label="Demo controls">
      <Button
        variant="ghost"
        size="s"
        small
        disabled={running}
        onClick={onHonest}
      >
        Run honest demo
      </Button>
      <Button
        variant="ghost"
        size="s"
        small
        disabled={running}
        onClick={onAttack}
      >
        Run attack demo
      </Button>
      <Button variant="ghost" size="s" small onClick={onReset}>
        Reset
      </Button>
    </div>
  );
}
