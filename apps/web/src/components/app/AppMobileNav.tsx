import { useState } from "react";
import { Menu } from "lucide-react";
import { Drawer, IconButton } from "@crawlpact/ui";
import { isAppNavItemActive, type AppNavGroup } from "../../config/app-nav";

/**
 * Customer navigation below `xl` (1024px in this project's remapped breakpoint scale), where the
 * AppNav.astro sidebar is not rendered. Same `APP_NAV` groups, in a left drawer (the side the
 * desktop sidebar lives on), so a customer on a phone or tablet reaches every dashboard section.
 * The `xl:hidden` here must stay the exact mirror of the sidebar's `hidden xl:flex`.
 */
export function AppMobileNav({
  groups,
  currentPath,
}: {
  groups: AppNavGroup[];
  currentPath: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="xl:hidden">
      <IconButton icon={<Menu />} label="Open menu" onClick={() => setOpen(true)} />
      <Drawer open={open} onOpenChange={setOpen} title="Dashboard" side="left">
        <nav aria-label="Dashboard navigation">
          {groups.map((group) => (
            <section key={group.heading} className="mb-5 last:mb-0">
              <h3 className="text-metadata font-semibold uppercase tracking-wide text-neutral-500">
                {group.heading}
              </h3>
              <ul className="mt-1.5 flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const current = isAppNavItemActive(item, currentPath);
                  return (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        aria-current={current ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={
                          current
                            ? "-mx-2 block rounded-control bg-brand-50 px-2 py-2.5 text-body font-medium text-brand-800"
                            : "-mx-2 block rounded-control px-2 py-2.5 text-body text-neutral-800 hover:bg-neutral-50"
                        }
                      >
                        {item.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>
      </Drawer>
    </div>
  );
}
