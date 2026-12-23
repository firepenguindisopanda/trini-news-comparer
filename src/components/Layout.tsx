import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

const MENU = [
  { to: "/", label: "Today" },
  { to: "/headlines", label: "Headlines" },
  { to: "/saved", label: "Saved" },
  { to: "/how-it-works", label: "How it works" },
];

function Logo() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26">
      <rect width="26" height="26" rx="3" className="fill-action" />
      <rect x="5" y="6" width="7" height="14" className="fill-paper" />
      <rect x="14" y="6" width="7" height="9" className="fill-paper" />
    </svg>
  );
}

export default function Layout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  // Move to the top of the new page, as a full page load would.
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col pb-14 sm:pb-0">
      <a
        href="#main"
        className="sr-only z-20 bg-ink px-4 py-3 font-semibold text-paper focus:not-sr-only focus:absolute"
      >
        Skip to content
      </a>

      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-6 px-4 sm:px-6">
          <Link to="/" className="flex min-h-14 items-center gap-2.5 text-[19px] font-extrabold tracking-tight">
            <Logo />
            Trinidad News Comparer
          </Link>
          {/* Fixed to the bottom on phones, in the header from tablet up. */}
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-line bg-paper sm:static sm:flex sm:gap-6 sm:border-0"
          >
            {MENU.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end
                className="flex min-h-14 items-center justify-center border-t-3 border-transparent text-center text-sm font-medium hover:text-action aria-[current=page]:border-action aria-[current=page]:font-bold sm:border-t-0 sm:border-b-3 sm:text-base"
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main id="main" ref={main} tabIndex={-1} className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
