"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Field,
  Form,
  Select,
  TextArea,
  text,
  values,
} from "@/components/controls";
import { useDraft } from "@/components/unsaved";
import { useWorkspace } from "@/components/workspace-provider";
import type { Job } from "@/lib/models";
import { payPeriods } from "./profile-form";

function preserveCurrentOption(
  options: readonly (readonly [string, string])[],
  current?: string,
) {
  if (current && !options.some(([value]) => value === current))
    return [...options, [current, current] as const];
  return options;
}

export function JobForm({ job, onSaved }: { job?: Job; onSaved?: () => void }) {
  const { canLeave } = useDraft();
  const { run, state, profileId } = useWorkspace();
  const [saved, setSaved] = useState<Job>();
  const [priorApplication, setPriorApplication] = useState(job?.prior_application || "none");
  const salary = job?.salary && typeof job.salary === "object" ? job.salary : {};
  const [estimated, setEstimated] = useState(Boolean(salary.estimate));
  return (
    <Form
      className="search-job-form"
      onSave={async (data) => {
        const result = await run<Job>("job", {
          ...values(data),
          ...(job ? { id: job.id } : {}),
          requirements: text(data, "requirements")
            .split("\n")
            .map((value) => value.trim())
            .filter(Boolean),
          salary: {
            min: Number(text(data, "salary_min")),
            max: Number(text(data, "salary_max")),
            currency: text(data, "salary_currency"),
            period: text(data, "salary_period"),
            basis: text(data, "salary_basis"),
            ...(salary.conversion && salary.currency === text(data, "salary_currency")
              ? { conversion: salary.conversion } : {}),
            ...(estimated ? {
              estimate: {
                sources: text(data, "estimate_sources").split(/\s+/).filter(Boolean),
                as_of: text(data, "estimate_date"),
                reason: text(data, "estimate_reason"),
                confidence: text(data, "estimate_confidence"),
              },
            } : {}),
          },
          expectation: {
            target: text(data, "expectation_target"),
            basis: text(data, "expectation_basis"),
            source: text(data, "expectation_source"),
            confidence: text(data, "expectation_confidence"),
          },
        });
        setSaved(result);
        onSaved?.();
      }}
    >
      {!job && <p>Enter a title and paste the advert. Add the employer, location and source URL if known. Copy requirements into separate lines below so you can check them against your experience.</p>}
      <Field
        label="Job title"
        name="title"
        defaultValue={job?.title}
        required
      />
      <Field label="Employer" name="employer" defaultValue={job?.employer} />
      <Field
        label="Exact location"
        name="location"
        defaultValue={job?.location}
      />
      <Field label="Source URL" name="url" type="url" defaultValue={job?.url} />
      <Field
        label="Company careers URL (optional)"
        name="careers_url"
        type="url"
        defaultValue={job?.careers_url}
      />
      <Field
        label="Recruiter email — if the advert requests email"
        name="email"
        type="email"
        defaultValue={job?.email}
      />
      <TextArea
        label="Paste the job advert"
        name="description"
        required
        defaultValue={job?.description}
      />
      <TextArea
        label="Requirements — one per line, review extracted requirements yourself"
        name="requirements"
        defaultValue={job?.requirements?.join("\n")}
      />
      <Field
        label="Closing date — if stated"
        name="closes"
        defaultValue={job?.closes}
      />
      <Field
        label="Listing posted — exact or approximate, if stated"
        name="posted_at"
        defaultValue={job?.posted_at}
      />
      <Field
        label="Listing reposted — if stated"
        name="reposted_at"
        defaultValue={job?.reposted_at}
      />
      <Field
        label="Seniority — if stated"
        name="seniority"
        defaultValue={job?.seniority}
      />
      <Select
        label="Work arrangement"
        name="work_arrangement"
        defaultValue={job?.work_arrangement ?? "unknown"}
        options={preserveCurrentOption(
          [
            ["", "Not stated"],
            ["unknown", "Unknown"],
            ["onsite", "Onsite"],
            ["hybrid", "Hybrid"],
            ["remote", "Remote"],
          ],
          job?.work_arrangement,
        )}
      />
      <Select
        label="Your eligibility for this specific job"
        name="eligibility"
        defaultValue={job?.eligibility || "unknown"}
        options={[
          ["unknown", "Needs confirmation"],
          ["confirmed", "Confirmed"],
          ["conflict", "Confirmed conflict"],
        ]}
      />
      <Select
        label="Sponsorship"
        name="sponsorship"
        defaultValue={job?.sponsorship || "unknown"}
        options={[
          ["unknown", "Unknown"],
          ["yes", "Available"],
          ["no", "Unavailable"],
        ]}
      />
      <Select
        label="Prior application"
        name="prior_application"
        value={priorApplication}
        onChange={(event) => setPriorApplication(event.target.value)}
        options={[
          ["none", "None recorded"],
          ["submitted", "Already submitted"],
          ["rejected", "Previously rejected"],
        ]}
      />
      {state?._workspace?.snapshot && priorApplication === "submitted" && (
        <Field
          label={`Actual submission date and time (${state._workspace.timezone})`}
          name="prior_submitted_on"
          type="datetime-local"
          required={!job || job.prior_application !== "submitted"}
        />
      )}
      <Select
        label="Availability"
        name="availability"
        defaultValue={job?.availability ?? "unverified"}
        options={preserveCurrentOption(
          [
            ["", "Not stated"],
            ["unverified", "Not verified"],
            ["retrieved", "I checked the live vacancy"],
            ["closed", "Closed"],
          ],
          job?.availability,
        )}
      />
      <details>
        <summary>Salary evidence and expectation</summary>
        <Select
          label="Salary source"
          name="salary_source"
          options={[["published", "Employer-published"], ["estimated", "Researched estimate (~)"]]}
          value={estimated ? "estimated" : "published"}
          onChange={(event) => setEstimated(event.target.value === "estimated")}
        />
        <Field
          label={estimated ? "Estimated minimum" : "Advertised minimum"}
          name="salary_min"
          type="number"
          step="any"
          defaultValue={salary.min || 0}
        />
        <Field
          label={estimated ? "Estimated maximum" : "Advertised maximum"}
          name="salary_max"
          type="number"
          step="any"
          defaultValue={salary.max || 0}
        />
        <Field
          label="Currency"
          name="salary_currency"
          defaultValue={salary.currency || ""}
        />
        <Select
          label="Pay period"
          name="salary_period"
          options={preserveCurrentOption(
            [["", "Not stated"], ["unknown", "Unknown"], ...payPeriods],
            salary.period,
          )}
          defaultValue={salary.period || ""}
        />
        <Select
          label="Pay basis"
          name="salary_basis"
          options={preserveCurrentOption(
            [
              ["", "Not stated"],
              ["unknown", "Unknown"],
              ["gross_base", "Gross base"],
            ],
            salary.basis,
          )}
          defaultValue={salary.basis || ""}
        />
        {estimated && <>
          <TextArea label="Salary research URLs (one per line)" name="estimate_sources"
            required defaultValue={salary.estimate?.sources.join("\n")} />
          <Field label="Salary research date" name="estimate_date" type="date"
            required defaultValue={salary.estimate?.as_of} />
          <TextArea label="How the evidence supports this estimate" name="estimate_reason"
            required defaultValue={salary.estimate?.reason} />
          <Select label="Estimate confidence" name="estimate_confidence"
            options={[["", "Select confidence"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]]}
            required defaultValue={salary.estimate?.confidence || ""} />
        </>}
        <Field
          label="Proposed expectation"
          name="expectation_target"
          defaultValue={job?.expectation?.target}
        />
        <TextArea
          label="Reason and evidence"
          name="expectation_basis"
          defaultValue={job?.expectation?.basis}
        />
        <TextArea
          label="Salary source URL"
          name="expectation_source"
          defaultValue={job?.expectation?.source}
        />
        <Select
          label="Confidence"
          name="expectation_confidence"
          options={preserveCurrentOption(
            [
              ["", "Not stated"],
              ["low", "Low"],
              ["medium", "Medium"],
              ["high", "High"],
            ],
            job?.expectation?.confidence,
          )}
          defaultValue={job?.expectation?.confidence || ""}
        />
      </details>
      {saved?.id && (
        <p role="status">
          {(saved.title || job?.title || "Role")} saved.{" "}
          <Link
            onNavigate={(event) => {
              if (!canLeave()) event.preventDefault();
            }}
            href={`/discover/?${new URLSearchParams({
              view: saved.saved ? "to-apply" : "jobs",
              opportunity: saved.id,
              ...(profileId ? { assessment_profile: profileId } : {}),
            })}`}
          >
            View saved role
          </Link>
        </p>
      )}
      <button>Save job</button>
    </Form>
  );
}
