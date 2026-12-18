"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "Exceptions queue" },
  { href: "/eval", label: "Evaluation" },
  { href: "/try", label: "Try your own case" },
  { href: "/audit", label: "Audit log" },
];

export function Header() {
  const path = usePathname();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-xs font-bold text-white">OX</span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-tight">Order Exceptions Agent</span>
            <span className="block text-[11px] leading-tight text-slate-500">Pilot demo for Northwind Goods (fictional sample store)</span>
          </span>
        </Link>
        <nav className="flex flex-wrap gap-1" aria-label="Main">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" || path.startsWith("/cases") : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cx("rounded-md px-2.5 py-1.5 text-xs font-medium sm:text-sm", active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
