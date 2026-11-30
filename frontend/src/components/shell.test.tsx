import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { Shell } from "./shell";

const fixture = vi.hoisted(() => ({
  pathname: "/discover/",
  push: vi.fn(),
  canLeave: vi.fn(() => true),
  refresh: vi.fn(),
  refreshError: "",
  profileId: "",
  client: { preview: false, hosted: false },
  state: {
    identity: { name: "Fictional Candidate" },
    profiles: [],
    jobs: [],
    applications: [],
    _workspace: { setup_complete: true, preferred_locations: [] },
  },
}));

vi.mock("./workspace-provider", () => ({ useWorkspace: () => fixture }));
vi.mock("./unsaved", () => ({
  useDraft: () => ({ canLeave: fixture.canLeave }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => fixture.pathname,
  useRouter: () => ({ push: fixture.push }),
}));
vi.mock("next/image", () => ({ default: () => null }));

const shell = () => (
  <Shell>
    <button>Save example</button>
  </Shell>
);

beforeEach(() => {
  fixture.pathname = "/discover/";
  fixture.push.mockReset();
  fixture.canLeave.mockReset().mockReturnValue(true);
  fixture.refresh.mockReset().mockResolvedValue(undefined);
  fixture.refreshError = "";
});

it("unifies navigation under Opportunities and keeps every other workspace page accessible", () => {
  render(shell());
  const navigation = screen.getByRole("navigation", {
    name: "Workspace sections",
  });
  expect(
    within(navigation)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href")?.replace(/\/?$/, "/")),
  ).toEqual(["/discover/", "/career/", "/search/", "/history/", "/settings/"]);
  expect(
    within(navigation).getByRole("link", { current: "page" }),
  ).toHaveAccessibleName("Opportunities");
  expect(
    screen.queryByRole("link", { name: "Applications" }),
  ).not.toBeInTheDocument();
  expect(
    screen
      .getByRole("link", { name: "Employment Agency — Opportunities" })
      .getAttribute("href"),
  ).toMatch(/^\/discover\/?$/);
  expect(document.title).toBe(
    "Opportunities | Employment Agency | Local workspace",
  );
});

it("labels the legacy root as Opportunities while its redirect is loading", () => {
  fixture.pathname = "/";
  render(shell());
  expect(
    screen.getByRole("heading", { name: "Opportunities", hidden: true }),
  ).toBeInTheDocument();
  const navigation = screen.getByRole("navigation", {
    name: "Workspace sections",
  });
  expect(
    within(navigation).getByRole("link", { current: "page" }),
  ).toHaveAccessibleName("Opportunities");
  expect(document.title).toBe(
    "Opportunities | Employment Agency | Local workspace",
  );
});

it("resizes the desktop separator with the keyboard and retains width across routes", () => {
  const { rerender } = render(shell());
  const separator = screen.getByRole("separator", {
    name: "Workspace navigation",
  });
  expect(separator).toHaveAttribute("aria-orientation", "vertical");
  expect(separator).toHaveAttribute("aria-valuemin", "80");
  expect(separator).toHaveAttribute("aria-valuemax", "272");
  expect(separator).toHaveAttribute("aria-valuenow", "272");
  expect(separator).toHaveAttribute(
    "aria-controls",
    "workspace-navigation-content",
  );

  fireEvent.keyDown(separator, { key: "ArrowLeft" });
  expect(separator).toHaveAttribute("aria-valuenow", "271");
  fireEvent.click(separator);
  fixture.pathname = "/career/";
  rerender(shell());
  expect(separator).toHaveAttribute("aria-valuenow", "271");

  fireEvent.keyDown(separator, { key: "Home" });
  expect(separator).toHaveAttribute("aria-valuenow", "80");
  fireEvent.keyDown(separator, { key: "ArrowRight" });
  expect(separator).toHaveAttribute("aria-valuenow", "219");
  fireEvent.keyDown(separator, { key: "ArrowRight" });
  expect(separator).toHaveAttribute("aria-valuenow", "220");
  fireEvent.keyDown(separator, { key: "ArrowLeft" });
  expect(separator).toHaveAttribute("aria-valuenow", "219");
  fireEvent.keyDown(separator, { key: "ArrowLeft" });
  expect(separator).toHaveAttribute("aria-valuenow", "80");
  fireEvent.keyDown(separator, { key: "End" });
  expect(separator).toHaveAttribute("aria-valuenow", "272");
  fireEvent.keyDown(separator, { key: " " });
  expect(separator).toHaveAttribute("aria-valuenow", "80");
  fireEvent.keyDown(separator, { key: "Enter" });
  expect(separator).toHaveAttribute("aria-valuenow", "272");
});

it("cancels a held desktop touch resize when focus is outside the navigation", () => {
  render(shell());
  const separator = screen.getByRole("separator", {
    name: "Workspace navigation",
  });
  const rail = screen.getByRole("complementary", {
    name: "Workspace navigation",
  });
  const start = {
    clientX: 200,
    isPrimary: true,
    pointerId: 1,
    pointerType: "touch",
  };
  fireEvent.keyDown(separator, { key: "ArrowLeft" });
  fireEvent.pointerDown(separator, start);
  fireEvent.pointerMove(separator, { ...start, clientX: 100 });
  expect(document.body).toHaveFocus();
  expect(rail).toHaveAttribute("data-dragging");
  expect(separator).toHaveAttribute("aria-valuenow", "80");

  expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false);
  expect(rail).not.toHaveAttribute("data-dragging");
  expect(separator).toHaveAttribute("aria-valuenow", "271");
  expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
});

function renderMobileDock() {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media === "(max-width: 900px)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  render(shell());
  return screen.getByRole("complementary", {
    name: "Workspace navigation",
  });
}

it("reveals the dock's full labels and context and returns focus when dismissed", () => {
  const dock = renderMobileDock();
  const handle = within(dock).getByRole("button", {
    name: "Expand workspace navigation",
  });
  const searchLink = within(dock).getByRole("link", {
    name: "Search preferences",
  });
  const summary = within(dock).getByText("Profile details");
  const profileDetails = summary.closest("details");
  expect(handle).toHaveAttribute("aria-expanded", "false");
  expect(within(searchLink).getByText("Search")).toBeInTheDocument();
  expect(searchLink.getAttribute("href")).toMatch(/^\/search\/?$/);
  expect(dock.querySelector(".rail-context")).toHaveAttribute("inert");

  fireEvent.keyDown(handle, { key: "ArrowUp" });
  expect(handle).toHaveAccessibleName("Collapse workspace navigation");
  expect(handle).toHaveAttribute("aria-expanded", "true");
  expect(
    within(dock).getByRole("link", { name: "Search preferences" }),
  ).toBeInTheDocument();
  expect(dock.querySelector(".rail-context")).not.toHaveAttribute("inert");
  expect(profileDetails).toHaveAttribute("open");

  fireEvent.click(summary);
  expect(profileDetails).not.toHaveAttribute("open");
  fireEvent.keyDown(summary, { key: "Escape" });
  expect(handle).toHaveAttribute("aria-expanded", "false");
  expect(handle).toHaveFocus();
  fireEvent.click(handle);
  expect(profileDetails).toHaveAttribute("open");
});

it("toggles once per edge tap even when the browser omits the click", () => {
  const dock = renderMobileDock();
  const handle = within(dock).getByRole("button", {
    name: "Expand workspace navigation",
  });
  const pointer = {
    isPrimary: true,
    pointerId: 1,
    pointerType: "touch",
    button: 0,
    clientX: 388,
    clientY: 57,
  };
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerUp(handle, pointer);
  expect(handle).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(handle, { detail: 1 });
  expect(handle).toHaveAttribute("aria-expanded", "true");

  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerUp(handle, pointer);
  expect(handle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(handle, { detail: 0 });
  expect(handle).toHaveAttribute("aria-expanded", "true");

  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerCancel(handle, pointer);
  expect(handle).toHaveAttribute("aria-expanded", "true");
});

it("searches Opportunities and respects unsaved changes before navigating", () => {
  fixture.pathname = "/career/";
  render(shell());
  const input = screen.getByRole("searchbox", { name: "Search roles" });
  fireEvent.change(input, { target: { value: "  platform engineer  " } });
  fixture.canLeave.mockReturnValue(false);
  fireEvent.submit(screen.getByRole("search", { name: "Search roles" }));
  expect(fixture.push).not.toHaveBeenCalled();
  fixture.canLeave.mockReturnValue(true);
  fireEvent.submit(screen.getByRole("search", { name: "Search roles" }));
  expect(fixture.push).toHaveBeenCalledWith("/discover/?q=platform+engineer");
  fireEvent.change(input, { target: { value: "  " } });
  fireEvent.submit(screen.getByRole("search", { name: "Search roles" }));
  expect(fixture.push).toHaveBeenLastCalledWith("/discover/");
});

it("keeps failed workspace refreshes visible with a retry across page navigation", () => {
  fixture.refreshError = "Unresolved refresh failure";
  const { rerender } = render(shell());
  fixture.pathname = "/history/";
  rerender(shell());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Unresolved refresh failure",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Retry workspace refresh" }),
  );
  expect(fixture.refresh).toHaveBeenCalledOnce();
});
