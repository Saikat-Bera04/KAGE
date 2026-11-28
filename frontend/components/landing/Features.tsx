import type { CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { KageLogo } from "@/components/ui/KageLogo";
import { StaticPill, StatusPill } from "@/components/ui/Pill";
import { StatusDot } from "@/components/ui/StatusDot";
import { BATCHES, POSTER_URL } from "@/lib/site";

export function Features() {
  return (
    <section
      className="features"
      id="features"
      aria-labelledby="features-title"
    >
      <span id="explore" className="anchor-top" aria-hidden="true" />
      <div className="wrap">
        <header className="sec-head">
          <StaticPill chip="How it works" label="Protocol Builders track" />
          <h2 id="features-title" data-reveal-lines="">
            <span className="ln">
              <span className="ln-i">Spending rules</span>
            </span>
            <span className="ln">
              <span className="ln-i">an AI cannot break</span>
            </span>
          </h2>
          <p
            className="sec-sub"
            data-reveal=""
            style={{ "--i": 0 } as CSSProperties}
          >
            Kage turns an AI agent&apos;s budget into a settlement rule. Break
            it, and anyone holding the batch key can prove it on chain.
          </p>
        </header>

        <div className="bento">
          {/* Card 1 — Signed mandates (2x2) */}
          <Card className="card--mandates" revealIndex={0}>
            <div
              className="card-img card-img--planet"
              style={{ "--img": `url(${POSTER_URL})` } as CSSProperties}
              aria-hidden="true"
            />
            <span className="sr">
              Illustration of a ringed planet in front of mint-green clouds
            </span>

            <div className="card-top">
              <StatusPill>
                <StatusDot tone="mint" pulse />
                <span>Diana testnet</span>
              </StatusPill>
            </div>

            <div className="card-copy">
              <div className="card-tag">Mandates</div>
              <h3>Set the rules once</h3>
              <p>
                Approved recipients, a per-payment cap, a total budget and an
                expiry. You sign it once with ML-DSA-87, and the agent can
                never step outside it.
              </p>
              <Button variant="ghost" size="s" href="/dashboard">
                Create a mandate
              </Button>
            </div>
          </Card>

          {/* Card 2 — Batches (2x1) */}
          <Card className="card--batches card--split" revealIndex={1}>
            <div className="card-copy">
              <div className="card-tag">Settlement</div>
              <h3>Every batch, on chain</h3>
              <p>
                The operator signs each batch with ML-DSA-87. It only pays out
                after the challenge window closes clean.
              </p>
            </div>

            <div className="mini-batches" aria-label="Recent batches">
              {BATCHES.map((batch, idx) => (
                <div className="mini-batch-row" key={batch.name}>
                  <div className="mini-batch-meta">
                    <span className="mini-batch-name">{batch.name}</span>
                    <span className="mini-batch-status">{batch.status}</span>
                  </div>
                  <div className="batch-track" aria-hidden="true">
                    <div
                      className="batch-fill"
                      style={
                        {
                          width: `${batch.progress}%`,
                          "--bi": idx,
                        } as CSSProperties
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Card 3 — Violation proofs (1x1) */}
          <Card className="card--proofs" revealIndex={2}>
            <div className="orbit-box" aria-hidden="true">
              <svg className="orbit-svg" viewBox="0 0 120 120" fill="none">
                <circle
                  cx="60"
                  cy="60"
                  r="24"
                  stroke="rgba(255,255,255,.35)"
                  strokeWidth="1"
                />
                <ellipse
                  cx="60"
                  cy="60"
                  rx="48"
                  ry="20"
                  transform="rotate(-24 60 60)"
                  stroke="rgba(255,255,255,.35)"
                  strokeWidth="1"
                />
                <ellipse
                  cx="60"
                  cy="60"
                  rx="48"
                  ry="20"
                  transform="rotate(32 60 60)"
                  stroke="rgba(255,255,255,.35)"
                  strokeWidth="1"
                />
                <g transform="rotate(-24 60 60)">
                  <circle r="5" fill="#9b8cff">
                    <animateMotion
                      dur="9s"
                      repeatCount="indefinite"
                      path="M12,60 A48,20 0 1,1 108,60 A48,20 0 1,1 12,60"
                    />
                  </circle>
                </g>
              </svg>
            </div>

            <div className="card-copy">
              <div className="big-num">6</div>
              <h3>Ways to prove a breach</h3>
              <p>
                Wrong agent, wrong recipient, too much, over budget, replay,
                expired. One transaction each.
              </p>
            </div>
          </Card>

          {/* Card 4 — Breach caught (1x1) */}
          <Card className="card--breach" revealIndex={3}>
            <div className="notif-stack" aria-hidden="true">
              <div className="notif-chip notif-chip--back">
                <StatusDot tone="violet" />
                <div>
                  <div className="notif-title">Operator slashed</div>
                  <div className="notif-sub">Bond split with challenger</div>
                </div>
              </div>
              <div className="notif-chip notif-chip--front">
                <StatusDot tone="violet" />
                <div>
                  <div className="notif-title">Mandate breach proven</div>
                  <div className="notif-sub">V2 · recipient not approved</div>
                </div>
              </div>
            </div>

            <div className="card-copy">
              <h3>The AI was fooled. Kage was not.</h3>
              <p>
                A watchtower catches the bad payment and slashes the operator
                before any money moves.
              </p>
            </div>
          </Card>

          {/* Card 5 — AI planner (2x1) */}
          <Card className="card--planner card--split" revealIndex={4}>
            <div className="card-copy">
              <div className="card-tag">AI planner</div>
              <h3>Plain words in, signed actions out</h3>
              <p>
                Tell the agent what to pay. It plans the payments; the mandate
                decides what can settle.
              </p>
            </div>

            <div className="chat-mini">
              <div className="chat-user">
                Pay Supplier A 180 and Supplier B 220 for November.
              </div>
              <div className="chat-kage">
                <KageLogo className="chat-kage-mark" />
                <div>
                  <div className="chat-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="chat-answer">
                    Planned 2 payments, 400 of your 500 budget. Both recipients
                    are approved. Sealed and sent to the operator.
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Card 6 — Receipts (2x1) */}
          <Card className="card--receipts" revealIndex={5}>
            <div
              className="card-img card-img--clouds"
              style={{ "--img": `url(${POSTER_URL})` } as CSSProperties}
              aria-hidden="true"
            />
            <span className="sr">
              Illustration of violet clouds under a starry sky
            </span>

            <div className="receipt-stat">
              <div className="receipt-num">7/7</div>
              <div className="receipt-sub">checks verified on chain</div>
            </div>

            <div className="card-copy">
              <div className="card-tag">Receipts</div>
              <h3>Verify it yourself</h3>
              <p>
                Every task gets a receipt anyone can re-check against QoreChain,
                without seeing what the task said.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
