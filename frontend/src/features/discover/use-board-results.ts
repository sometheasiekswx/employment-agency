import { useMemo } from "react";
import { applicationSection, compareDestinations, destination, hasRecordedSubmission } from "@/lib/format";
import { currentRemoval } from "@/lib/job-removal";
import type { Application, ApplicationQueueEntry, Job, RankedJob } from "@/lib/models";
import { type DiscoveryView, filterOpportunities, searchOpportunities } from "./discovery";

interface BoardInputs {
  jobs: Job[];
  latestJobs: Map<string, Job>;
  rows: RankedJob[];
  applications: Map<string, Application>;
  effectiveQueue: Map<string, ApplicationQueueEntry>;
  priorities: string[];
  preview: boolean;
  view: DiscoveryView;
  section: string;
  removedView: boolean;
  includeHistorical: boolean;
  query: string;
  selectedId: string;
  employerScope: string;
  location: string;
  statusFilter: string;
}

export function unassessedRole(job: Job): RankedJob {
  return {
    job,
    match: {
      eligible_for_preparation: false,
      hard_conflicts: [],
      unknowns: [],
      gaps: [],
      evidence: [],
      preferences: [],
      salary_expectation: {},
    },
  };
}

export function useBoardResults({
  jobs, latestJobs, rows, applications, effectiveQueue, priorities, preview, view, section,
  removedView, includeHistorical, query, selectedId, employerScope, location, statusFilter,
}: BoardInputs) {
  const searching = Boolean(query.trim());
  const applicationView = view === "applications";
  const toApplyView = view === "to-apply";
  // Queue membership and locations survive clicks, page changes and inspector movement.
  const {
    applicationJobs, earlierQueueRoles, searchableApplications, applicationRows,
    listingIds, pendingRole, pending, assessedById, discoveryRows, removedRows, incomingRows,
  } = useMemo(() => {
    const applicationJobs = {
      active: new Map<string, Job>(),
      submitted: new Map<string, Job>(),
    };
    const searchableApplications = new Map<string, Job>();
    const earlierQueueRoles = new Set<string>();
    for (const [id, app] of applications) {
      const job = latestJobs.get(id)!;
      const entry = effectiveQueue.get(id);
      const stage = currentRemoval(job)
        ? "removed"
        : entry?.stage ?? applicationSection(app, job);
      if (stage === "active" || stage === "submitted") {
        const archived = entry?.archived ?? Boolean(app.archived);
        if (searching) {
          searchableApplications.set(id, job);
          if (archived) earlierQueueRoles.add(id);
        }
        if (!archived || includeHistorical) applicationJobs[stage].set(id, job);
      }
    }
    // A listing can record an earlier submission independently of any saved version.
    for (const [id, job] of latestJobs) {
      if (
        job.prior_application === "submitted" &&
        applications.get(id)?.status !== "submitted" &&
        !currentRemoval(job)
      ) {
        applicationJobs.submitted.set(id, job);
        if (searching) searchableApplications.set(id, job);
      }
    }
    const listingIds = new Set(jobs.map(({ id }) => id));
    const pendingRole = (job: Job) =>
      listingIds.has(job.id) &&
      !currentRemoval(job) &&
      !(preview && job.demo_active) &&
      !hasRecordedSubmission(applications.get(job.id), job) &&
      !job.company?.submitted_vacancy;
    const pending = new Map(
      [...latestJobs].filter(([, job]) => Boolean(job.saved) && pendingRole(job)),
    );
    const assessedById = new Map(rows.map((row) => [row.job.id, row]));
    const discoveryRows = [
      ...rows.filter(({ job }) => pendingRole(job)),
      ...jobs.flatMap(({ id }) => {
        const job = latestJobs.get(id)!;
        return !assessedById.has(id) && pendingRole(job)
          ? [unassessedRole(job)]
          : [];
      }),
    ];
    const applicationRows = view !== "applications" ? [] : (
      section === "all"
        ? [
            ...applicationJobs.active.values(),
            ...applicationJobs.submitted.values(),
          ]
        : section === "active" || section === "submitted"
          ? [...applicationJobs[section].values()]
          : []
    ).map(unassessedRole);
    const removedRows: RankedJob[] = [...latestJobs.values()]
      .filter((job) => currentRemoval(job))
      .map(
        (job) => assessedById.get(job.id) || unassessedRole(job),
      );
    const incomingRows = discoveryRows.filter(({ job }) => !job.saved);
    return {
      applicationJobs, earlierQueueRoles, searchableApplications, applicationRows,
      listingIds, pendingRole, pending, assessedById, discoveryRows, removedRows, incomingRows,
    };
  }, [
    applications, latestJobs, effectiveQueue, searching, includeHistorical,
    jobs, preview, rows, section, view,
  ]);
  const searchResults = useMemo(() => searching
    ? searchOpportunities(query, {
        jobs: incomingRows.map(({ job }) => job),
        "to-apply": pending.values(),
        applications: searchableApplications.values(),
        removed: removedRows.map(({ job }) => job),
      }, selectedId)
    : undefined, [searching, query, incomingRows, pending, searchableApplications, removedRows, selectedId]);
  const {
    pausedResults, scopedEmployerName, scopedRows, locations, filteredRows,
  } = useMemo(() => {
    const availableIncoming = incomingRows.filter(
      ({ job }) => !job.company?.cooling,
    );
    const pausedResults = incomingRows.length > 0 && !availableIncoming.length;
    // A saved role can still hold a slot under its vacancy link while conflicting evidence blocks applying.
    const matchesEmployerScope = ({ company, hiring_employer_verified }: Job) =>
      company?.id === employerScope &&
      (hiring_employer_verified || Boolean(company.vacancy_id));
    const scopedEmployer = employerScope
      ? [...latestJobs.values()].find(matchesEmployerScope)
      : undefined;
    const scopedEmployerName = scopedEmployer?.company?.name || scopedEmployer?.employer || "Company";
    const sourceRows = removedView
      ? removedRows
      : applicationView
        ? applicationRows
        : toApplyView
          ? discoveryRows.filter(({ job }) =>
              pending.has(job.id) && (!employerScope || matchesEmployerScope(job)),
            )
          : availableIncoming;
    const scopedRows = filterOpportunities(
      sourceRows,
      { query: "", location: "", view, removed: removedView },
      priorities,
    );
    const locations = [
      ...new Set([
        ...scopedRows.map(({ job }) => destination(job, priorities)),
        ...(location ? [location] : []),
      ]),
    ].sort((a, b) => compareDestinations(a, b, priorities));
    // Global search uses searchResults. It never needs a second text search.
    const filteredRows = !location && !statusFilter ? scopedRows : filterOpportunities(
      scopedRows,
      {
        query: "",
        location,
        view,
        removed: removedView,
      },
      priorities,
    ).filter(({ job }) => {
      if (!statusFilter) return true;
      const app = applications.get(job.id);
      if (statusFilter === "submitted") return hasRecordedSubmission(app, job);
      if (statusFilter === "new")
        return !app && job.prior_application !== "rejected" &&
          (!preview || job.demo_new !== false);
      return app?.status === statusFilter;
    });
    return {
      pausedResults, scopedEmployerName, scopedRows, locations, filteredRows,
    };
  }, [
    incomingRows, employerScope, latestJobs, removedView, removedRows, applicationView,
    applicationRows, toApplyView, discoveryRows, pending, view, priorities, location,
    statusFilter, applications, preview,
  ]);
  return {
    applicationJobs, earlierQueueRoles, listingIds, pendingRole, pending, assessedById,
    removedRows, searchResults, pausedResults, scopedEmployerName, scopedRows, locations, filteredRows,
  };
}
