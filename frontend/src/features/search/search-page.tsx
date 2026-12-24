"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Compass, MapPin, Plus, ShieldCheck } from "lucide-react";
import {
  Action,
  Field,
  Form,
  Select,
  text,
  values,
} from "@/components/controls";
import { useWorkspace } from "@/components/workspace-provider";
import { useDraft } from "@/components/unsaved";
import { pageIndex, pageSize, ResultPages } from "@/components/result-pages";
import type { Job } from "@/lib/models";
import { ProfileForm } from "./profile-form";
import { JobForm } from "./job-form";
import { JobDescription } from "./job-description";
import { SearchResults } from "./search-results";
import { Runs } from "./runs";
import { DiscoveryPanel } from "./discovery-panel";

export function SearchPage() {
  const { state, client, profileId, selectProfile, run } = useWorkspace();
  const local = !client.hosted && !client.preview;
  const profile = state.profiles.find((item) => item.id === profileId);
  const [editing, setEditing] = useState<Job>();
  const [showSaved, setShowSaved] = useState(false);
  const [listingPage, setListingPage] = useState(0);
  const [listingQuery, setListingQuery] = useState("");
  const query = listingQuery.trim().toLocaleLowerCase();
  const listings = showSaved && query ? state.jobs.filter((job) =>
    `${job.title} ${job.employer} ${job.location ?? ""}`.toLocaleLowerCase().includes(query),
  ) : state.jobs;
  const pageCount = Math.ceil(listings.length / pageSize);
  const index = pageIndex(listingPage, pageCount);
  const { canLeave } = useDraft();
  const profileHeading = useRef<HTMLHeadingElement>(null);
  const opportunityHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const focusSection = () => {
      if (window.location.hash === "#search-profiles")
        profileHeading.current?.focus();
      if (window.location.hash === "#add-opportunity")
        opportunityHeading.current?.focus();
    };
    focusSection();
    window.addEventListener("hashchange", focusSection);
    return () => window.removeEventListener("hashchange", focusSection);
  }, []);
  return (
    <div className="search-preferences-page secondary-page">
      <nav className="search-page-actions" aria-label="Opportunity tools">
        <Link
          href="/discover/"
          className="button secondary"
          onNavigate={(event) => {
            if (!canLeave()) event.preventDefault();
          }}
        >
          <Compass size={16} aria-hidden="true" />
          Discover roles
        </Link>
        {!local && (
          <a href="#rank-jobs" className="button secondary">Rank saved jobs</a>
        )}
        <a href="#add-opportunity" className="button primary">
          <Plus size={16} aria-hidden="true" />
          Add opportunity
        </a>
      </nav>
      {local && <DiscoveryPanel key={state._workspace.path} />}
      <div className="search-preferences-grid">
        <section className="secondary-panel search-profile-panel">
          <h2 id="search-profiles" ref={profileHeading} tabIndex={-1}>Search profiles</h2>
          {local && profile && !state.jobs.length && (
            <p><a href="#add-opportunity">Add your first job</a> to compare it with this profile.</p>
          )}
          {state.profiles.length > 0 && <Select
            label="Active profile"
            name="active_profile"
            options={state.profiles.map((profile) => [
              profile.id,
              profile.name,
            ])}
            value={profileId}
            onChange={(event) => {
              if (canLeave()) selectProfile(event.target.value);
            }}
          />}
          <details key={state.profiles.length ? "additional-profile" : "first-profile"} open={state.profiles.length === 0 ? true : undefined}>
            <summary>{state.profiles.length ? "Create another profile" : "Create your first profile"}</summary>
            <ProfileForm />
          </details>
          {profile ? (
            <details key={profile.id} open>
              <summary>Edit {profile.name}</summary>
              <ProfileForm profile={profile} />
            </details>
          ) : null}
        </section>
        <section className="secondary-panel search-locations-panel">
          <h2>Preferred locations</h2>
          {profile?.locations.length ? (
            <ol className="search-location-list" role="list">
              {profile.locations.map((location, index) => (
                <li className="search-location" key={`${location}-${index}`}>
                  <span className="search-location-icon">
                    <MapPin size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>{location}</strong>
                    <span>Priority {index + 1}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">
              Add locations to a search profile to shape your shortlist.
            </p>
          )}
          <div className="secondary-inline-note">
            <ShieldCheck size={17} aria-hidden="true" />
            <p>
              Location preferences and work rights are checked separately. Add
              only work rights you can confirm.
            </p>
          </div>
        </section>
      </div>
      <div className="secondary-two-column search-tools-grid">
        <section className="secondary-panel search-sources-panel">
          <h2>Live sources</h2>
          <Form
            onSave={async (data) => {
              await run("source", values(data));
            }}
          >
            <Select
              label="Adapter"
              name="kind"
              options={[
                ["greenhouse", "Greenhouse"],
                ["lever", "Lever"],
                ...(local ? [
                  ["smartrecruiters", "SmartRecruiters"],
                  ["ashby", "Ashby"],
                  ["workable", "Workable"],
                  ["weworkremotely", "We Work Remotely RSS"],
                  ["remotive", "Remotive"],
                ] as const : []),
              ]}
            />
            <Field label="Employer board identifier" name="board" required
              aria-describedby={local ? "public-feed-identifiers" : undefined} />
            {local && <small id="public-feed-identifiers">
              For a remote feed, enter a category. We Work Remotely accepts all, programming, full-stack, or devops. Remotive accepts
              all, software-dev, devops, product, data, or qa.
            </small>}
            <button>Add source</button>
          </Form>
          {state.sources.map((source) => (
            <div className="search-source-row" key={source.id}>
              <p>
                {source.kind}: {source.board}{" "}
                <span className="pill">{source.status}</span>
              </p>
              <Action
                run={async () => {
                  await run("discover", { id: source.id });
                }}
              >
                Refresh
              </Action>
              <small>
                {source.checked_at || "Not checked"} {source.error}
              </small>
            </div>
          ))}
        </section>
        <section className="secondary-panel search-import-panel">
          <h2 id="add-opportunity" ref={opportunityHeading} tabIndex={-1}>
            Add an opportunity
          </h2>
          <Form
            onSave={async (data) => {
              await run("url", { url: text(data, "url") });
            }}
          >
            <Field
              label="Job URL with JobPosting structured data"
              name="url"
              type="url"
              required
            />
            <button>Import URL</button>
          </Form>
          <details key={editing?.id || "new-job"} open={Boolean(editing)}>
            <summary>
              {editing
                ? "Edit job details"
                : "Paste an advert or add details manually"}
            </summary>
            {editing ? (
              <JobDescription job={editing}>
                {(description) => (
                  <JobForm job={{ ...editing, description }} onSaved={() => setEditing(undefined)} />
                )}
              </JobDescription>
            ) : <JobForm />}
          </details>
          <details onToggle={(event) => setShowSaved(event.currentTarget.open)}>
            <summary>Saved jobs ({state.jobs.length})</summary>
            {showSaved && (state.jobs.length > pageSize || listingQuery) && (
              <Field label="Filter saved jobs" name="listing_query" type="search"
                value={listingQuery} onChange={(event) => {
                  setListingQuery(event.target.value);
                  setListingPage(0);
                }} />
            )}
            {showSaved && <ResultPages label="Saved job pages" index={index} count={pageCount} onChange={setListingPage} />}
            {showSaved && query && !listings.length && <p>No saved jobs match this filter.</p>}
            {showSaved && listings.slice(index * pageSize, (index + 1) * pageSize).map((job) => (
              <p className="search-saved-job" key={job.id}>
                {job.title} · {job.employer}{" "}
                <button
                  onClick={() => {
                    if (canLeave()) setEditing(job);
                  }}
                >
                  Edit details
                </button>
              </p>
            ))}
          </details>
        </section>
      </div>
      <div className="search-preparation-tools">
        <SearchResults key={profileId} />
        <Runs />
      </div>
    </div>
  );
}
