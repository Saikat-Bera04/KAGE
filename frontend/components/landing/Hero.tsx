import { Header } from "./Header";
import { DEMO_VIDEO_URL, POSTER_URL, VIDEO_URL } from "@/lib/site";

export function Hero() {
  return (
    <section className="frame" id="top">
      <video
        className="sky"
        aria-hidden="true"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster={POSTER_URL}
        src={VIDEO_URL}
      />
      <div className="veil" aria-hidden="true" />
      <Header />
      <div className="screen">
        <main className="hero">
          <a className="pill" href="#new">
            <span className="chip">New</span>
            <span className="pill-label">Live on Diana testnet</span>
            <svg viewBox="0 0 9.5 8" fill="none" aria-hidden="true">
              <path
                d="M0.7 4H8.8M5.6 0.75 8.85 4 5.6 7.25"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>

          <h1>
            <span className="ln">
              <span className="ln-i">AI proposes.</span>
            </span>
            <span className="ln">
              <span className="ln-i">The rollup enforces.</span>
            </span>
          </h1>

          <p>
            Give AI agents a budget they cannot break, enforced on chain,
            post-quantum.
          </p>

          <div className="cta">
            <a className="btn ghost" href={DEMO_VIDEO_URL}>
              Watch demo
            </a>
            <a className="btn solid" href="#explore">
              Explore
            </a>
          </div>
        </main>
      </div>
    </section>
  );
}
