"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  {
    href: "/ask",
    label: "Ask",
    short: "Ask",
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" aria-hidden>
        <path d="M2.5 3h11v7.5H7.2L4 13.3v-2.8H2.5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/cap",
    label: "Cap Sheet",
    short: "Cap Sheet",
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" aria-hidden>
        <path d="M3 13V6M8 13V3M13 13V9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/trade",
    label: "Trade Machine",
    short: "Trade",
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" aria-hidden>
        <path d="M11 2l3 3-3 3M14 5H5M5 8l-3 3 3 3M2 11h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/players",
    label: "Player Eval",
    short: "Players",
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" aria-hidden>
        <circle cx="8" cy="5" r="2.6" stroke="currentColor" strokeWidth="1.8" />
        <path d="M2.8 13.4c.9-2.6 2.8-3.9 5.2-3.9s4.3 1.3 5.2 3.9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
] as const;

/** Module navigation: a vertical rail on desktop, four tabs on phones. */
export function NavRail() {
  const pathname = usePathname();
  return (
    <nav aria-label="Modules" className="flex gap-1 md:flex-col md:gap-1.5">
      {ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-2 text-[13px] transition-colors md:flex-none md:justify-start md:gap-2.5 md:px-3 md:text-sm ${
              active ? "bg-royal text-bone" : "text-silver hover:bg-graphite-panel hover:text-bone"
            }`}
          >
            {/* Four labels with icons do not fit in 320 px. */}
            <span className="contents max-[359px]:hidden">{item.icon}</span>
            <span className="font-medium tracking-wide md:hidden">{item.short}</span>
            <span className="hidden font-medium tracking-wide md:inline">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
