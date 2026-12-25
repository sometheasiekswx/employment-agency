"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Compass,
  ChevronDown,
  History,
  Search,
  Plus,
  Settings2,
  HardDrive,
  Cloud,
  SlidersHorizontal,
  Sparkles,
  UserRound,
} from "lucide-react";
import { AppearanceControl } from "./appearance-control";
import { NavHover } from "./nav-hover";
import { useWorkspace } from "./workspace-provider";
import { useDraft } from "./unsaved";
import { applicationQueues } from "@/features/applications/queues";
import { WorkspaceSetup } from "@/features/settings/workspace-settings";
import { PublicPreviewNotice } from "./public-preview-notice";
import { useWorkspaceNavigation } from "./use-workspace-navigation";
import "./workspace-navigation.css";
import type { Profile } from "@/lib/models";

const pages = [
  {
    href: "/discover/",
    label: "Opportunities",
    compactLabel: "Roles",
    icon: <Compass />,
  },
  {
    href: "/career/",
    label: "Career profile",
    compactLabel: "Profile",
    icon: <UserRound />,
  },
  {
    href: "/search/",
    label: "Search preferences",
    compactLabel: "Search",
    icon: <SlidersHorizontal />,
  },
  {
    href: "/history/",
    label: "History",
    icon: <History />,
  },
  {
    href: "/settings/",
    label: "Settings",
    icon: <Settings2 />,
  },
];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function ProfileContext({
  profile,
  locations,
  detailsOpen,
  children,
}: {
  profile?: Profile;
  locations: string[];
  detailsOpen?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="profile-context">
      <p className="profile-context-label">Active profile</p>
      <p className="profile-context-name">
        {profile?.name || "No search profile"}
      </p>
      <details className="profile-context-details" open={detailsOpen}>
        <summary>
          Profile details <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <dl>
          <div>
            <dt>Role family</dt>
            <dd>{profile?.roles.join(", ") || "Not set"}</dd>
          </div>
          <div>
            <dt>Locations</dt>
            <dd>{locations.join(", ") || "Not set"}</dd>
          </div>
          <div>
            <dt>Work model</dt>
            <dd>{profile?.arrangements.join(", ") || "Any work model"}</dd>
          </div>
          <div>
            <dt>Seniority</dt>
            <dd>{profile?.seniority.join(", ") || "Not specified"}</dd>
          </div>
        </dl>
        {children}
      </details>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, client, refreshError, profileId, refresh } = useWorkspace();
  const { canLeave } = useDraft();
  const workspaceHeader = useRef<HTMLElement>(null);
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const keyboardInput = useRef(false);
  const {
    mobile,
    expanded,
    dockExpanded,
    sidebarWidth,
    sidebarMin,
    sidebarMax,
    panel,
    handle,
    attachHandle,
    handleEvents,
    changeExpanded,
    cancelGesture,
  } = useWorkspaceNavigation();
  const current = pages.find(({ href }) => href === pathname) || pages[0];
  const isDiscover = current.href === "/discover/";
  const profile = state.profiles.find(({ id }) => id === profileId);
  const locations = profile?.locations.length
    ? profile.locations
    : state._workspace.preferred_locations;
  const owner = state.identity.name || "Your workspace";
  const avatar = initials(state.identity.name || "Employment Agency");
  const label = client.preview
    ? "Public demo"
    : client.hosted
      ? "Private cloud workspace"
      : "Local workspace";
  const queueCount = applicationQueues(state.applications).length;
  const workspaceMode = (
    <span className="workspace-mode">
      {client.hosted ? (
        <Cloud aria-hidden="true" />
      ) : (
        <HardDrive aria-hidden="true" />
      )}
      {label}
    </span>
  );
  useEffect(() => {
    document.title = `${current.label} | Employment Agency | ${label}`;
    if (mobileMenu.current) mobileMenu.current.open = false;
  }, [current.label, label]);
  useEffect(() => {
    const header = workspaceHeader.current;
    if (!header) return;
    const root = document.documentElement;
    const syncHeaderHeight = () => {
      root.style.setProperty(
        "--workspace-header-height",
        `${header.offsetHeight}px`,
      );
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(syncHeaderHeight);
    observer?.observe(header);
    syncHeaderHeight();
    const closeMenu = ({ target }: PointerEvent) => {
      const menu = mobileMenu.current;
      if (menu?.open && target instanceof Node && !menu.contains(target)) {
        menu.open = false;
      }
    };
    document.addEventListener("pointerdown", closeMenu);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--workspace-header-height");
      document.removeEventListener("pointerdown", closeMenu);
    };
  }, []);
  const guardedNavigation = (event: { preventDefault: () => void }) => {
    if (!canLeave()) {
      event.preventDefault();
      return;
    }
    if (mobileMenu.current) mobileMenu.current.open = false;
    if (mobile && expanded) changeExpanded(false);
  };
  const searchRoles = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canLeave()) return;
    const query = new FormData(event.currentTarget).get("q");
    const search = new URLSearchParams();
    if (typeof query === "string" && query.trim())
      search.set("q", query.trim());
    router.push(`/discover/${search.size ? `?${search}` : ""}`);
  };
  const workspaceNav = (
    <nav
      key="sections"
      className="workspace-nav nav-hover-group"
      aria-label="Workspace sections"
    >
      {pages.map(({ href, label, compactLabel, icon }) => (
        <Link
          key={href}
          href={href}
          className="workspace-nav-link nav-item"
          aria-label={
            mobile &&
            !expanded &&
            compactLabel &&
            !label.startsWith(compactLabel)
              ? `${compactLabel}, ${label}`
              : label
          }
          aria-current={current.href === href ? "page" : undefined}
          title={label}
          onNavigate={guardedNavigation}
        >
          <span className="workspace-nav-icon" aria-hidden="true">
            {icon}
          </span>
          <span className="nav-label">
            <span className="workspace-nav-full-label">{label}</span>
            <span className="workspace-nav-compact-label">
              {compactLabel ?? label}
            </span>
          </span>
        </Link>
      ))}
      <NavHover />
    </nav>
  );
  const railContext = (
    <div key="context" className="rail-context" inert={mobile && !dockExpanded}>
      <ProfileContext
        profile={profile}
        locations={locations}
        detailsOpen={mobile ? dockExpanded : undefined}
      >
        <p className="rail-summary">
          <span>
            <strong>{state.jobs.length}</strong>{" "}
            {state.jobs.length === 1 ? "role" : "roles"}
          </span>
          <span>
            <strong>{queueCount}</strong>{" "}
            {queueCount === 1 ? "application" : "applications"}
          </span>
        </p>
      </ProfileContext>
    </div>
  );
  const mobileActions = (
    <div className="mobile-header-actions">
      <AppearanceControl />
      <details
        className="mobile-menu"
        ref={mobileMenu}
        onBlur={(event) => {
          if (
            keyboardInput.current &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            event.currentTarget.open = false;
          }
        }}
        onKeyDown={(event) => {
          const menu = event.currentTarget;
          if (event.key === "Escape" && menu.open) {
            menu.open = false;
            menu.querySelector("summary")?.focus();
            event.stopPropagation();
          }
        }}
      >
        <summary
          aria-label={`${avatar} — Workspace options`}
          title="Workspace options"
        >
          <span className="workspace-avatar" aria-hidden="true">
            {avatar}
          </span>
        </summary>
        <div className="mobile-menu-panel">
          {state._workspace.setup_complete && !isDiscover && (
            <Link
              href="/search/#add-opportunity"
              onNavigate={guardedNavigation}
            >
              <Sparkles aria-hidden="true" />
              Add opportunities
            </Link>
          )}
          <ProfileContext profile={profile} locations={locations} />
          <div className="workspace-owner">
            <strong>{owner}</strong>
            {workspaceMode}
          </div>
        </div>
      </details>
    </div>
  );
  return (
    <div
      className="workspace"
      onDragStartCapture={(event) => {
        // WebKit can start dragging a link that moves under the pointer during a resize.
        if (panel.current?.hasAttribute("data-dragging"))
          event.preventDefault();
      }}
      onKeyDownCapture={() => {
        keyboardInput.current = true;
      }}
      onPointerDownCapture={({ target }) => {
        keyboardInput.current = false;
        if (
          mobile &&
          expanded &&
          target instanceof Node &&
          !panel.current?.contains(target)
        ) {
          changeExpanded(false);
        }
      }}
      onFocusCapture={({ target }) => {
        const header = workspaceHeader.current;
        if (
          !header ||
          !keyboardInput.current ||
          !(target instanceof HTMLElement) ||
          !target.closest("main") ||
          target.closest("dialog[open]") ||
          !mobile
        )
          return;
        if (expanded) changeExpanded(false, { animate: false });
        requestAnimationFrame(() => {
          if (document.activeElement !== target) return;
          // Keep keyboard focus clear of both the masthead and the fixed dock.
          const bounds = target.getBoundingClientRect();
          const top = Math.max(0, header.getBoundingClientRect().bottom) + 8;
          const bottom =
            (handle.current?.getBoundingClientRect().top ?? innerHeight) - 8;
          const offset =
            bounds.top < top
              ? bounds.top - top
              : Math.max(0, bounds.bottom - bottom);
          if (offset) window.scrollBy({ top: offset, behavior: "instant" });
        });
      }}
      data-page={current.href.split("/")[1]}
    >
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <aside
        ref={panel}
        className="workspace-header"
        aria-label="Workspace navigation"
        data-expanded={expanded}
        data-dock-expanded={dockExpanded}
        style={
          {
            "--workspace-sidebar-compact": `${sidebarMin}px`,
            "--workspace-sidebar-full": `${sidebarMax}px`,
            "--workspace-sidebar-width": `${sidebarWidth}px`,
          } as CSSProperties
        }
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          const canceled = cancelGesture();
          if (!canceled && !expanded) return;
          if (!canceled) changeExpanded(false);
          handle.current?.focus();
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <Link
          href="/discover/"
          className="brand"
          aria-label="Employment Agency — Opportunities"
          onNavigate={guardedNavigation}
        >
          <Image
            src="/agency-header-on-dark.svg"
            alt=""
            width={1236}
            height={330}
            className="brand-wordmark brand-wordmark-dark"
            loading="eager"
          />
          <Image
            src="/agency-header-on-light.svg"
            alt=""
            width={1236}
            height={330}
            className="brand-wordmark brand-wordmark-light"
            loading="eager"
          />
          <Image
            src="/agency-favicon.svg"
            alt=""
            width={40}
            height={40}
            className="brand-glyph"
          />
        </Link>
        {mobile ? (
          <button
            ref={attachHandle}
            type="button"
            className="workspace-navigation-handle"
            aria-label={
              dockExpanded
                ? "Collapse workspace navigation"
                : "Expand workspace navigation"
            }
            aria-expanded={dockExpanded}
            aria-controls="workspace-navigation-content"
            {...handleEvents}
          />
        ) : (
          <div
            ref={attachHandle}
            className="workspace-navigation-handle"
            role="separator"
            tabIndex={0}
            aria-label="Workspace navigation"
            aria-orientation="vertical"
            aria-controls="workspace-navigation-content"
            aria-valuemin={sidebarMin}
            aria-valuemax={sidebarMax}
            aria-valuenow={sidebarWidth}
            {...handleEvents}
          />
        )}
        <div
          className="workspace-navigation-scroll"
          id="workspace-navigation-content"
        >
          {mobile ? [workspaceNav, railContext] : [railContext, workspaceNav]}
          <div className="rail-bottom">
            <div className="rail-identity" inert={mobile && !dockExpanded}>
              <span className="workspace-avatar" aria-hidden="true">
                {avatar}
              </span>
              <div className="workspace-owner">
                <strong>{owner}</strong>
                {workspaceMode}
              </div>
            </div>
            <div className="desktop-appearance">
              <AppearanceControl />
            </div>
          </div>
          {state._workspace.setup_complete && !isDiscover && (
            <Link
              className="workspace-dock-add button secondary"
              href="/search/#add-opportunity"
              onNavigate={guardedNavigation}
              inert={!expanded}
            >
              <Plus aria-hidden="true" /> Add opportunities
            </Link>
          )}
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar" ref={workspaceHeader}>
          <div className="page-heading">
            <h1>{current.label}</h1>
            {state._workspace.demo === true && (
              <span className="demo-label">
                {client.preview ? "Public demo" : "Demo · fictional profile"}
              </span>
            )}
          </div>
          {state._workspace.setup_complete && !isDiscover && (
            <form
              className="workspace-search"
              role="search"
              aria-label="Search roles"
              action="/discover/"
              method="get"
              onSubmit={searchRoles}
            >
              <Search aria-hidden="true" />
              <label
                className="visually-hidden"
                htmlFor="workspace-role-search"
              >
                Search roles
              </label>
              <input
                id="workspace-role-search"
                type="search"
                name="q"
                placeholder="Search roles"
              />
              <button
                type="submit"
                className="secondary"
                aria-label="Search roles"
              >
                <Search aria-hidden="true" />
              </button>
            </form>
          )}
          <div className="workspace-topbar-actions">
            {state._workspace.setup_complete && isDiscover && (
              <Link
                className="button primary workspace-primary-action"
                href="/search/#add-opportunity"
                aria-label="Add opportunities"
                title="Add opportunities"
                onNavigate={guardedNavigation}
              >
                <Plus className="workspace-add-icon" aria-hidden="true" />
                <span>Add opportunities</span>
              </Link>
            )}
            {mobileActions}
          </div>
        </header>
        <div className="desk">
          {client.preview && (
            <PublicPreviewNotice resume={client.demoDrafts?.demoResume} />
          )}
          {refreshError && (
            <p role="alert" className="error">
              {refreshError}{" "}
              <button
                type="button"
                className="secondary"
                onClick={() => void refresh().catch(() => {})}
              >
                Retry workspace refresh
              </button>
            </p>
          )}
          <main
            key={JSON.stringify([pathname, state._workspace.path])}
            id="content"
            tabIndex={-1}
          >
            {state._workspace.setup_complete ? children : <WorkspaceSetup />}
          </main>
        </div>
      </div>
    </div>
  );
}
