import Link from "next/link";
import { KageLogo } from "@/components/ui/KageLogo";
import { NAV_LINKS } from "@/lib/site";

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-inner">
        <a className="brand brand--s" href="#top" aria-label="Kage — top">
          <KageLogo />
          <span className="brand-word">Kage</span>
        </a>

        <nav className="foot-links" aria-label="Footer">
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

        <span className="foot-copy">
          © 2026 Kage · MIT · Testnet prototype
        </span>
      </div>
    </footer>
  );
}
