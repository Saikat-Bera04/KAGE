"use client";

import { useEffect } from "react";

export function ClientEffects() {
  // 1. Entrance animation (A8)
  useEffect(() => {
    const html = document.documentElement;
    if (!html.classList.contains("intro")) return;

    let started = false;
    let finished = false;
    let fallbackFontTimer: ReturnType<typeof setTimeout> | undefined;
    let endTimer: ReturnType<typeof setTimeout> | undefined;

    const lastBtn = document.querySelector(".cta .btn:last-child");

    function cleanup() {
      if (finished) return;
      finished = true;
      html.classList.remove("intro", "intro-play");
      if (endTimer) clearTimeout(endTimer);
      if (lastBtn) {
        lastBtn.removeEventListener("animationend", onBtnEnd);
      }
    }

    function onBtnEnd(e: Event) {
      if (e.target === lastBtn) {
        cleanup();
      }
    }

    function start() {
      if (started || finished) return;
      started = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (finished) return;
          html.classList.add("intro-play");
          if (lastBtn) {
            lastBtn.addEventListener("animationend", onBtnEnd);
          }
          endTimer = setTimeout(cleanup, 3000);
        });
      });
    }

    fallbackFontTimer = setTimeout(start, 700);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (fallbackFontTimer) clearTimeout(fallbackFontTimer);
        start();
      });
    } else {
      start();
    }

    return () => {
      if (fallbackFontTimer) clearTimeout(fallbackFontTimer);
      if (endTimer) clearTimeout(endTimer);
      if (lastBtn) lastBtn.removeEventListener("animationend", onBtnEnd);
    };
  }, []);

  // 2. Background video playback (A10)
  useEffect(() => {
    const video = document.querySelector("video.sky") as HTMLVideoElement | null;
    const frame = document.querySelector(".frame");
    if (!video) return;

    video.muted = true;
    let heroVisible = true;

    function play() {
      if (!video || !heroVisible) return;
      if (video.paused) {
        const p = video.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {});
        }
      }
    }

    function onVisibility() {
      if (document.visibilityState === "visible") {
        play();
      }
    }

    function onInteract() {
      play();
    }

    play();
    video.addEventListener("canplay", play);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointerdown", onInteract, {
      passive: true,
      once: true,
    });
    window.addEventListener("touchstart", onInteract, {
      passive: true,
      once: true,
    });
    window.addEventListener("scroll", onInteract, {
      passive: true,
      once: true,
    });

    let observer: IntersectionObserver | undefined;
    if (frame && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            heroVisible = entry.isIntersecting;
            if (heroVisible) {
              play();
            } else if (!video.paused) {
              video.pause();
            }
          }
        },
        { threshold: 0 }
      );
      observer.observe(frame);
    }

    return () => {
      video.removeEventListener("canplay", play);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      window.removeEventListener("scroll", onInteract);
      if (observer) observer.disconnect();
    };
  }, []);

  // 3. Scroll reveals + Card 5 typing (S3, C2, C5)
  useEffect(() => {
    const reduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const targets = document.querySelectorAll(
      "[data-reveal], [data-reveal-lines]"
    );
    if (targets.length === 0 || !("IntersectionObserver" in window)) return;

    const timers: Array<ReturnType<typeof setTimeout>> = [];

    function onTransitionEnd(e: Event) {
      const el = e.currentTarget as HTMLElement;
      if (e.target === el || el.hasAttribute("data-reveal-lines")) {
        el.classList.add("is-done");
        el.removeEventListener("transitionend", onTransitionEnd);
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.classList.add("is-in");
          el.addEventListener("transitionend", onTransitionEnd);
          observer.unobserve(el);

          if (el.classList.contains("card--planner")) {
            el.setAttribute("data-typed", "typing");
            const t = setTimeout(() => {
              el.setAttribute("data-typed", "done");
            }, 700);
            timers.push(t);
          }
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -8% 0px" }
    );

    targets.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      timers.forEach((t) => clearTimeout(t));
      targets.forEach((el) =>
        el.removeEventListener("transitionend", onTransitionEnd)
      );
    };
  }, []);

  // 4. Ribbon pause when off screen (B4)
  useEffect(() => {
    const ribbons = document.querySelector("section.ribbons");
    if (!ribbons || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ribbons.classList.toggle("paused", !entry.isIntersecting);
        }
      },
      { threshold: 0 }
    );
    observer.observe(ribbons);

    return () => observer.disconnect();
  }, []);

  // 5. Card spotlight (C4)
  useEffect(() => {
    const canHover =
      window.matchMedia && window.matchMedia("(hover: hover)").matches;
    if (!canHover) return;

    const cards = document.querySelectorAll<HTMLElement>(".card");
    if (cards.length === 0) return;

    let rafId = 0;
    let pending: { card: HTMLElement; x: number; y: number } | null = null;

    function flush() {
      rafId = 0;
      if (!pending) return;
      pending.card.style.setProperty("--mx", `${pending.x}px`);
      pending.card.style.setProperty("--my", `${pending.y}px`);
      pending = null;
    }

    function onPointerMove(e: PointerEvent) {
      const card = e.currentTarget as HTMLElement;
      const rect = card.getBoundingClientRect();
      pending = {
        card,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      if (!rafId) {
        rafId = requestAnimationFrame(flush);
      }
    }

    cards.forEach((card) =>
      card.addEventListener("pointermove", onPointerMove)
    );

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      cards.forEach((card) =>
        card.removeEventListener("pointermove", onPointerMove)
      );
    };
  }, []);

  // 6. SMIL pause under reduced motion (C5 card 3)
  useEffect(() => {
    const reduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) return;

    const svgs = document.querySelectorAll<SVGSVGElement>(".orbit-svg");
    svgs.forEach((svg) => {
      if (typeof svg.pauseAnimations === "function") {
        svg.pauseAnimations();
      }
    });
  }, []);

  return null;
}
