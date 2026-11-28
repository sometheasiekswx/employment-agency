import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { DraftProvider } from "@/components/unsaved";
import { ApiResponseError } from "@/lib/api";
import type { Job } from "@/lib/models";
import { ApplicationException } from "./application-exception";

const fixture = vi.hoisted(() => {
  const action = vi.fn();
  return { action, client: { action }, refresh: vi.fn(async () => {}), jobs: [] as Job[] };
});

vi.mock("@/components/workspace-provider", () => ({
  useWorkspace: () => ({
    client: fixture.client,
    profileId: "profile-a",
    refresh: fixture.refresh,
    state: { _workspace: { timezone: "UTC" }, jobs: fixture.jobs },
  }),
}));

const listing: Job = {
  id: "role-a",
  employer: "Fictional Harbour Group",
  title: "Platform Engineer",
  url: "https://careers.example.test/platform",
  published_alias_proof: "a".repeat(64),
};
const refreshed = {
  ...listing,
  employer: "Fictional Harbour Company",
  published_alias_proof: "b".repeat(64),
};

const companies = {
  job_id: listing.id,
  employer: null,
  employers: [
    { id: "harbour", name: "Fictional Harbour", aliases: ["Port Group"] },
    { id: "other", name: "Fictional Other", aliases: [] },
  ],
  linked_listings: [],
  status: {},
};

beforeEach(() => {
  fixture.action.mockReset();
  fixture.refresh.mockReset();
  fixture.refresh.mockResolvedValue(undefined);
  fixture.jobs.length = 0;
});

function open(publishedAlias?: string, initialEmployer?: typeof companies.employers[number], suggestion = listing.employer) {
  let company = {
    ...companies,
    employer: initialEmployer ?? null,
    suggested_employer: suggestion,
    published_alias: publishedAlias,
    published_alias_proof: publishedAlias ? listing.published_alias_proof : undefined,
  };
  fixture.action.mockImplementation(async (operation: string) => {
    if (operation === "company-roles") return company;
    if (operation === "company-map") return {};
    throw new Error(operation);
  });
  const onResolved = vi.fn(async () => {});
  const form = (job: Job) => (
    <DraftProvider>
      <ApplicationException
        job={job}
        mode="pending"
        blocker={{
          code: initialEmployer ? "employer_evidence_conflict" : "employer_unresolved",
          message: "Confirm the hiring employer.",
        }}
        onResolved={onResolved}
      />
    </DraftProvider>
  );
  const view = render(form(publishedAlias ? listing : { ...listing, published_alias_proof: undefined }));
  return {
    onResolved,
    showListing: (job: Job) => view.rerender(form(job)),
    updateCompany: (job: Job) => {
      company = { ...company, suggested_employer: job.employer, published_alias: job.employer, published_alias_proof: job.published_alias_proof };
    },
  };
}

async function chooseEmployer(user: ReturnType<typeof userEvent.setup>, query: string, name: string) {
  const input = await screen.findByRole("combobox", { name: "Hiring employer" });
  await user.clear(input);
  await user.type(input, query);
  await user.click(screen.getByRole("option", { name }));
  return input;
}

it("confirms the advertised name without typing and restores the suggestion after clearing an edit", async () => {
  const { onResolved } = open(listing.employer);
  const user = userEvent.setup();
  const field = await screen.findByRole("combobox", { name: "Hiring employer" });
  const confirm = screen.getByRole("button", { name: "Confirm employer" });
  expect(field).toHaveValue("");
  expect(field).toHaveAttribute("placeholder", listing.employer);
  expect(confirm).toBeEnabled();
  await user.type(field, "other");
  expect(field).toHaveValue("other");
  expect(screen.getByRole("option", { name: "Fictional Other" })).toBeVisible();
  await user.clear(field);
  expect(field).toHaveAttribute("placeholder", listing.employer);
  await user.click(confirm);
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith("company-map", expect.objectContaining({
    job_id: listing.id, name: listing.employer, match_existing_name: true, use_suggested_name: true, record_alias: false,
  }));
});

it("requires an explicit choice when there is no usable advertised name", async () => {
  open(undefined, undefined, "");
  const field = await screen.findByRole("combobox", { name: "Hiring employer" });
  expect(field).toHaveAttribute("placeholder", "Search or enter a company");
  expect(screen.getByRole("button", { name: "Confirm employer" })).toBeDisabled();
});

it("filters existing companies by name or alias and selects by keyboard without submitting", async () => {
  const { onResolved } = open();
  const user = userEvent.setup();
  const field = await screen.findByRole("combobox", { name: "Hiring employer" });
  await user.type(field, "pOrT");
  expect(screen.getByRole("option", { name: "Fictional Harbour" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "Fictional Other" })).toBeNull();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(field).toHaveValue("pOrT");
  await user.keyboard("{ArrowDown}{Enter}");
  expect(field).toHaveValue("Fictional Harbour");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(fixture.action.mock.calls.filter(([op]) => op === "company-map")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Confirm employer" }));
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith("company-map", expect.objectContaining({ employer_id: "harbour" }));
});

it("confirms the entered name when a suggestion is left unselected, even after a previous selection", async () => {
  const { onResolved } = open(listing.employer);
  const user = userEvent.setup();
  const confirm = await screen.findByRole("button", { name: "Confirm employer" });
  expect(confirm).toBeEnabled();
  const field = await chooseEmployer(user, "harb", "Fictional Harbour");
  await user.click(screen.getByRole("checkbox", { name: /verified alias/ }));
  await user.clear(field);
  await user.type(field, "   ");
  expect(confirm).toBeDisabled();
  await user.type(field, "Fictional  ");
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(screen.queryByRole("checkbox", { name: /verified alias/ })).toBeNull();
  await user.click(confirm);
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith("company-map", expect.objectContaining({
    job_id: listing.id, name: "Fictional", match_existing_name: true, record_alias: false,
  }));
  const payload = fixture.action.mock.calls.find(([op]) => op === "company-map")?.[1];
  expect(payload).not.toHaveProperty("employer_id");
});

it("prefills a confirmed employer and clears its vacancy link when correcting the company", async () => {
  fixture.jobs.push({
    ...listing, id: "related", title: "Related role", hiring_employer_verified: true,
    company: { id: "harbour", remaining: 2, cooling: false },
  });
  const { onResolved } = open(undefined, companies.employers[0]);
  const user = userEvent.setup();
  const field = await screen.findByRole("combobox", { name: "Hiring employer" });
  expect(field).toHaveValue("Fictional Harbour");
  await user.selectOptions(screen.getByLabelText("Same vacancy as (optional)"), "related");
  await user.type(screen.getByLabelText("Requisition ID (optional)"), "REQ-19");
  await user.clear(field);
  await user.type(field, "New Company");
  expect(screen.queryByLabelText("Same vacancy as (optional)")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Confirm employer" }));
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith("company-map", expect.objectContaining({
    name: "New Company", replace_employer: true, same_job_id: "", requisition: "REQ-19",
  }));
});

it("records an explicit published alias and clears agreement when the selected employer changes", async () => {
  const { onResolved } = open(listing.employer);
  const user = userEvent.setup();
  await screen.findByRole("combobox", { name: "Hiring employer" });
  expect(screen.queryByRole("checkbox", { name: /verified alias/ })).toBeNull();
  await chooseEmployer(user, "harb", "Fictional Harbour");
  const first = screen.getByRole("checkbox", {
    name: /published hiring name “Fictional Harbour Group” is a verified alias of Fictional Harbour/,
  });
  expect(first).not.toBeChecked();
  await user.click(first);
  expect(first).toBeChecked();
  await chooseEmployer(user, "other", "Fictional Other");
  expect(
    screen.getByRole("checkbox", { name: /verified alias of Fictional Other/ }),
  ).not.toBeChecked();
  await chooseEmployer(user, "harb", "Fictional Harbour");
  const returned = screen.getByRole("checkbox", {
    name: /verified alias of Fictional Harbour/,
  });
  expect(returned).not.toBeChecked();
  await user.click(returned);
  await user.click(screen.getByRole("button", { name: "Confirm employer" }));
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith(
    "company-map",
    expect.objectContaining({
      job_id: listing.id,
      confirmed: true,
      employer_id: "harbour",
      record_alias: true,
      published_alias: listing.employer,
      published_alias_proof: listing.published_alias_proof,
    }),
  );
});

it.each([undefined, listing.employer])(
  "maps an employer without adding an alias unless the user confirms it (%s)",
  async (publishedAlias) => {
    const { onResolved } = open(publishedAlias);
    const user = userEvent.setup();
    await chooseEmployer(user, "harb", "Fictional Harbour");
    const alias = screen.queryByRole("checkbox", { name: /verified alias/ });
    if (publishedAlias) expect(alias).not.toBeChecked();
    else expect(alias).toBeNull();
    await user.click(screen.getByRole("button", { name: "Confirm employer" }));
    await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
    expect(fixture.action).toHaveBeenCalledWith(
      "company-map",
      expect.objectContaining({
        job_id: listing.id,
        confirmed: true,
        employer_id: "harbour",
        record_alias: false,
      }),
    );
    const data = fixture.action.mock.calls.find(([operation]) => operation === "company-map")?.[1];
    expect(data).not.toHaveProperty("published_alias");
    expect(data).not.toHaveProperty("published_alias_proof");
  },
);

it("loads the new proof for an updated listing without carrying over consent or losing other input", async () => {
  const { onResolved, showListing, updateCompany } = open(listing.employer);
  const user = userEvent.setup();
  const employer = await chooseEmployer(user, "harb", "Fictional Harbour");
  await user.click(screen.getByRole("checkbox", { name: /Fictional Harbour Group/ }));
  await user.type(screen.getByRole("textbox", { name: "Requisition ID (optional)" }), "REQ-19");
  updateCompany(refreshed);
  showListing(refreshed);

  const latest = await screen.findByRole("checkbox", { name: /Fictional Harbour Company/ });
  expect(latest).not.toBeChecked();
  expect(screen.queryByRole("checkbox", { name: /Fictional Harbour Group/ })).toBeNull();
  expect(employer).toHaveValue("Fictional Harbour");
  expect(screen.getByRole("textbox", { name: "Requisition ID (optional)" })).toHaveValue("REQ-19");
  await user.click(latest);
  await user.click(screen.getByRole("button", { name: "Confirm employer" }));
  await waitFor(() => expect(onResolved).toHaveBeenCalledOnce());
  expect(fixture.action).toHaveBeenCalledWith(
    "company-map",
    expect.objectContaining({
      job_id: listing.id,
      employer_id: "harbour",
      published_alias: refreshed.employer,
      published_alias_proof: refreshed.published_alias_proof,
      requisition: "REQ-19",
    }),
  );
});

it("submits only the reviewed proof and reloads after a stale confirmation is refused", async () => {
  const { onResolved, showListing, updateCompany } = open(listing.employer);
  const user = userEvent.setup();
  const employer = await chooseEmployer(user, "harb", "Fictional Harbour");
  await user.click(screen.getByRole("checkbox", { name: /Fictional Harbour Group/ }));
  await user.type(screen.getByRole("textbox", { name: "Requisition ID (optional)" }), "REQ-19");
  updateCompany(refreshed);
  fixture.action.mockRejectedValueOnce(
    new ApiResponseError("Review the current published hiring employer.", 409, "employer_alias_changed", listing.id),
  );
  fixture.refresh.mockImplementationOnce(async () => showListing(refreshed));
  await user.click(screen.getByRole("button", { name: "Confirm employer" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Review the current published hiring employer.");
  expect(fixture.action).toHaveBeenCalledWith(
    "company-map",
    expect.objectContaining({
      job_id: listing.id,
      employer_id: "harbour",
      published_alias: listing.employer,
      published_alias_proof: listing.published_alias_proof,
    }),
  );
  expect(fixture.refresh).toHaveBeenCalledOnce();
  expect(await screen.findByRole("checkbox", { name: /Fictional Harbour Company/ })).not.toBeChecked();
  expect(employer).toHaveValue("Fictional Harbour");
  expect(screen.getByRole("textbox", { name: "Requisition ID (optional)" })).toHaveValue("REQ-19");
  expect(onResolved).not.toHaveBeenCalled();
});
