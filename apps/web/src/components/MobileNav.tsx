import { useState } from "react";
import { Menu } from "lucide-react";
import { Drawer, IconButton } from "@crawlpact/ui";
import {
  isCurrentPublicSection,
  type PublicNavEntry,
  type PublicNavLink,
} from "../config/public-nav";

/**
 * Mobile/tablet primary navigation (SRS §9.6, §10.15) — the only client-side JS most marketing
 * pages need beyond the audit form. It renders the same `PUBLIC_NAV` as the desktop header, so the
 * two always express one IA: direct links first, then each group as a labelled section (not a
 * nested accordion — a drawer is already one interaction deep, and a second level hides links).
 *
 * The `xl:hidden` below must stay the exact mirror of SiteHeader.astro's `xl:flex` — this project
 * remaps Tailwind's breakpoint scale, so `xl:` here means 1024px, not Tailwind's stock 1280px.
 */
export function MobileNav({
  nav,
  signInHref,
  ctaHref,
  ctaLabel,
  currentPath,
}: {
  nav: PublicNavEntry[];
  signInHref: string;
  ctaHref: string;
  ctaLabel: string;
  currentPath: string;
}) {
  const [open, setOpen] = useState(false);
  const directLinks = nav.filter((entry) => entry.kind === "link");
  const groups = nav.filter((entry) => entry.kind === "group");

  function item(link: PublicNavLink) {
    const current = isCurrentPublicSection(link.href, currentPath);
    return (
      <li key={link.href}>
        <a
          href={link.href}
          aria-current={current ? "page" : undefined}
          className={
            current
              ? "-mx-2 flex items-center rounded-control bg-brand-50 px-2 py-2.5 text-body font-medium text-brand-800"
              : "-mx-2 flex items-center rounded-control px-2 py-2.5 text-body text-neutral-800 hover:bg-neutral-50"
          }
        >
          {link.label}
        </a>
      </li>
    );
  }

  return (
    <div className="flex items-center gap-2 xl:hidden">
      <a
        href={ctaHref}
        className="hidden rounded-control bg-brand-600 px-3.5 py-2 text-supporting font-medium text-white hover:bg-brand-700 md:inline-block"
      >
        {ctaLabel}
      </a>
      <IconButton icon={<Menu />} label="Open menu" onClick={() => setOpen(true)} />
      <Drawer open={open} onOpenChange={setOpen} title="Menu" side="right">
        <nav aria-label="Primary">
          <ul className="flex flex-col">
            {directLinks.map((entry) => item({ label: entry.label, href: entry.href }))}
          </ul>
          {groups.map((group) =>
            group.columns.map((column) => (
              <section
                key={`${group.id}-${column.heading}`}
                aria-labelledby={`mnav-${group.id}-${column.heading}`}
                className="mt-5 border-t border-neutral-200 pt-4"
              >
                <h3
                  id={`mnav-${group.id}-${column.heading}`}
                  className="text-metadata font-semibold uppercase tracking-wide text-neutral-500"
                >
                  {group.label} · {column.heading}
                </h3>
                <ul className="mt-1.5 flex flex-col">{column.links.map(item)}</ul>
              </section>
            )),
          )}
        </nav>
        <div className="mt-6 flex flex-col gap-2 border-t border-neutral-200 pt-5">
          <a
            href={ctaHref}
            className="block rounded-control bg-brand-600 px-4 py-3 text-center text-body font-medium text-white hover:bg-brand-700"
          >
            {ctaLabel}
          </a>
          <a
            href={signInHref}
            className="block rounded-control border border-neutral-300 px-4 py-3 text-center text-body font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Sign in
          </a>
        </div>
      </Drawer>
    </div>
  );
}
