"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { KageLogo } from "@/components/ui/KageLogo";
import { NAV_LINKS, REPO_URL } from "@/lib/site";

export function Header() {
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("click", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("click", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <header
      ref={barRef}
      className="bar"
      data-open={open ? "true" : "false"}
    >
      <a className="brand" aria-label="Kage — home" href="#top">
        <KageLogo />
        <span className="brand-word">Kage</span>
      </a>

      <nav className="links" aria-label="Primary">
        {NAV_LINKS.map((item) =>
          item.external ? (
            <a
              key={item.label}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {item.label}
            </a>
          ) : item.href.startsWith("#") ? (
            <a key={item.label} href={item.href}>
              {item.label}
            </a>
          ) : (
            <Link key={item.label} href={item.href}>
              {item.label}
            </Link>
          )
        )}
      </nav>

      <div className="actions">
        <a
          className="btn ghost"
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          GitHub
        </a>
        <Link className="btn solid" href="/dashboard">
          Launch app
        </Link>
        <button
          id="menu-btn"
          type="button"
          className="menu"
          aria-label={open ? "Close menu" : "Menu"}
          aria-expanded={open}
          aria-controls="menu-sheet"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
        >
          <svg viewBox="0 0 20 14" fill="none" aria-hidden="true">
            <path
              d="M0 1h20M0 7h20M0 13h20"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <nav id="menu-sheet" className="sheet" aria-label="Menu">
          {NAV_LINKS.map((item) =>
            item.external ? (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
              >
                {item.label}
              </a>
            ) : item.href.startsWith("#") ? (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            )
          )}
          <Link
            className="btn solid"
            href="/dashboard"
            onClick={() => setOpen(false)}
          >
            Launch app
          </Link>
        </nav>
      </div>
    </header>
  );
}
