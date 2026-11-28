"use client";

import Link from "next/link";
import {
  Fragment,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Bookmark,
  ChevronRight,
  CircleMinus,
  Ellipsis,
  MessageSquare,
  RotateCcw,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { ApiResponseError, WorkspaceChangedError } from "@/lib/api";
import { useDraft } from "@/components/unsaved";
import { OpportunityApplication } from "@/features/applications/opportunity-application";
import { ApplicationVersions } from "@/features/applications/application-versions";
import {
  ApplicationException,
  canResolveCompanyBlocker,
  companyBlockerMessage,
} from "@/features/applications/application-exception";
import { CompanySubmission } from "@/features/applications/company-submission";
import { SubmissionRecord } from "@/features/applications/submission-records";
import { RoleAgentWork } from "@/features/applications/agent-application";
import { Action, Check, Select } from "@/components/controls";
import { NavHover } from "@/components/nav-hover";
import { useWorkspace } from "@/components/workspace-provider";
import {
  applicationRoleId,
  applicationSection,
  compareDestinations,
  destination,
  errorMessage,
  hasRecordedSubmission,
} from "@/lib/format";
import type {
  Application,
  ApplicationBlocker,
  CompanyBestMatches,
  Job,
  JobRemoval,
  RankedJob,
  SubmissionAttempt,
} from "@/lib/models";
import { currentRemoval } from "@/lib/job-removal";
import {
  RemovalFeedback,
  RemovalNotice,
  RemovalRecovery,
} from "./removal-feedback";
import { useJobRemoval } from "./use-job-removal";
import {
  advertisedSalary,
  applicationsByJob,
  displayedBlocker,
  employerQueueHref,
  filterOpportunities,
  groupOpportunities,
  opportunitySearchSources,
  remainingEvidenceGaps,
  requirementEvidence,
  roleStatus,
  pendingActionLabel,
  pendingCapacityStatus,
  searchOpportunities,
  stacksAtPendingLimit,
  type DiscoveryView,
  type OpportunitySearchScope,
} from "./discovery";
import { OpportunityInspector, type RolePanel } from "./opportunity-inspector";
import { OpportunityListingLink } from "./opportunity-listing-link";
import { useInteractionMotion } from "./interaction-motion";
import { useReviewOrder } from "./use-review-order";
import { useBoardLayout } from "./use-board-layout";
import { cachedRanking, loadRanking } from "./rankings";
import { CompanyMark, employerLogo } from "./company-mark";
import {
  ApplicationInstructions,
  ResearchInstructions,
} from "./agent-instructions";
import { AgentQueueProgress } from "./agent-queue";
import "./discover.css";
import "./opportunities.css";

interface RankingState {
  key: string;
  profileId: string;
  rows: RankedJob[];
  error: string;
}

type SavedChoice =
  | { saved: boolean; pending: true }
  | { saved: boolean; pending: false; refreshRead: number };

const pendingPageSize = 50;
const shortlistHistoryKey = "employmentAgencyShortlistInspector";
const applicationStages = [
  ["active", "Active"],
  ["submitted", "Submitted"],
  ["removed", "Removed"],
] as const;

function unassessedRole(job: Job): RankedJob {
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

const mobileInspectorQuery = "(max-width: 1000px)";
const compactToolbarQuery = "(max-width: 900px)";

function subscribeToToolbarWidth(listener: () => void) {
  const query = window.matchMedia(compactToolbarQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function subscribeToInspectorWidth(listener: () => void) {
  const query = window.matchMedia(mobileInspectorQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function useMobileInspector() {
  return useSyncExternalStore(
    subscribeToInspectorWidth,
    () => window.matchMedia(mobileInspectorQuery).matches,
    () => false,
  );
}

export function DiscoverPage() {
  const { canLeave, registerHistoryGuard } = useDraft();
  const animateInteractions = useInteractionMotion();
  const [motionRevision, setMotionRevision] = useState(0);
  const bookmarkAnimations = useRef(new Set<Animation>());
  const motionAllowed = useRef(false);
  useLayoutEffect(() => {
    motionAllowed.current = animateInteractions;
  }, [animateInteractions]);
  const { state, stateRead, client, run, notify, refresh, isCurrentWorkspace, profileId, selectProfile } =
    useWorkspace();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [preparedVersion, setPreparedVersion] = useState<{
    workspace: string;
    application: Application;
  }>();
  const [recentSubmission, setRecentSubmission] = useState<SubmissionAttempt>();
  const localJourney =
    Boolean(state._workspace.agent_queue) && !client.hosted && !client.preview;
  const params = useSearchParams();
  const { back, replace } = useRouter();
  const [routeQuery, setOptimisticQuery] = useOptimistic(params.toString());
  const filters = new URLSearchParams(routeQuery);
  const effectiveQueue = useMemo(
    () => new Map(state.application_queue?.map((entry) => [entry.job_id, entry])),
    [state.application_queue],
  );
  const applications = useMemo(
    () => applicationsByJob(state.applications, state.application_queue),
    [state.applications, state.application_queue],
  );
  const roleRecords = useMemo(() => {
    const roles = new Map(state.jobs.map((job) => [job.id, job]));
    for (const [id, app] of applications) {
      if (!roles.has(id))
        roles.set(id, {
          id,
          title: app.title,
          employer: app.employer,
          removals: state.unlisted_removals?.[id],
        });
    }
    // A confirmed submission can outlive its listing and have no linked
    // documents. Use the stored role name without attaching an older draft.
    for (let index = state.applications.length - 1; index >= 0; index--) {
      const version = state.applications[index];
      const id = applicationRoleId(version);
      if (!roles.has(id) && effectiveQueue.get(id)?.stage === "submitted")
        roles.set(id, {
          id,
          title: version.title,
          employer: version.employer,
          prior_application: "submitted",
          removals: state.unlisted_removals?.[id],
        });
    }
    return [...roles.values()];
  }, [applications, effectiveQueue, state.applications, state.jobs, state.unlisted_removals]);
  const removal = useJobRemoval({ jobs: roleRecords, client, refresh });
  const [storedChoices, setSavedChoices] = useState<Record<string, SavedChoice>>({});
  // A read begun after the receipt is authoritative, including a newer
  // choice in another tab. Earlier, failed and superseded reads cannot apply it.
  const choices = Object.entries(storedChoices);
  const unsyncedChoices = choices.filter(([, choice]) =>
    choice.pending || choice.refreshRead > stateRead,
  );
  const savedOverrides = unsyncedChoices.length === choices.length
    ? storedChoices
    : Object.fromEntries(unsyncedChoices);
  if (savedOverrides !== storedChoices) setSavedChoices(savedOverrides);
  const legacyMarked = new Set(
    state.agent_intents?.filter((intent) => intent.marked).map((intent) => intent.id),
  );
  const latestJobs = new Map(
    roleRecords.map((job) => [
      job.id,
      removal.jobWithRemoval({
        ...job,
        saved:
          savedOverrides[job.id]?.saved ?? Boolean(job.saved || legacyMarked.has(job.id)),
      }),
    ]),
  );
  const applicationId = filters.get("application");
  const requestedApplication =
    state.applications.find((app) => app.id === applicationId) ??
    (preparedVersion?.workspace === state._workspace.path &&
    preparedVersion.application.id === applicationId
      ? preparedVersion.application
      : undefined);
  const requestedRoleId = requestedApplication
    ? applicationRoleId(requestedApplication)
    : "";
  const requestedJob = latestJobs.get(requestedRoleId);
  const query = filters.get("q") || "";
  const searching = Boolean(query.trim());
  const rawSearchSource = searching ? filters.get("source") : null;
  const searchScope = opportunitySearchSources.find(
    ([source]) => source === rawSearchSource,
  )?.[0] ?? "all";
  const rawStatus = filters.get("status") || "";
  const rawView = filters.get("view");
  const rawSection = filters.get("section");
  const removedView =
    filters.get("removed") === "true" ||
    rawStatus === "rejected" ||
    (rawView === "applications" &&
      (rawSection === "removed" || rawSection === "rejected")) ||
    (!searching && Boolean(currentRemoval(requestedJob)));
  const legacySubmittedFilter =
    rawView !== "applications" && rawStatus === "submitted";
  const linkedListingSubmission =
    !searching && requestedJob?.prior_application === "submitted" &&
    applications.get(requestedRoleId)?.status !== "submitted";
  if (!removedView && (legacySubmittedFilter || linkedListingSubmission)) {
    filters.set("view", "applications");
    filters.set("section", "submitted");
  }
  const legacySavedFilter =
    !removedView &&
    filters.get("view") !== "applications" &&
    rawStatus === "saved";
  const requestedView = filters.get("view");
  const toApplyLink =
    legacySavedFilter ||
    requestedView === "saved" ||
    requestedView === "to-apply" ||
    (requestedView === "applications" && rawSection === "agent");
  const view: DiscoveryView = removedView
    ? "applications"
    : toApplyLink && !(legacySubmittedFilter || linkedListingSubmission)
      ? "to-apply"
      : requestedView === "applications"
        ? "applications"
        : "jobs";
  const applicationView = view === "applications";
  const toApplyView = view === "to-apply";
  const agentTools = localJourney && toApplyView && !searching;
  const employerScope = toApplyView ? filters.get("employer") || "" : "";
  const section = removedView ? "removed" : filters.get("section") || "active";
  if (requestedView && requestedView !== view) filters.set("view", view);
  if (toApplyView && rawSection === "agent") {
    const destinationAlias = filters.get("destination");
    if (destinationAlias && !filters.has("location"))
      filters.set("location", destinationAlias);
    filters.delete("destination");
  }
  if (!applicationView && (rawSection === "agent" || legacySavedFilter)) {
    filters.set("view", view);
    filters.delete("section");
    if (legacySavedFilter) filters.delete("status");
  }
  const queryString = filters.toString();
  const offset = Number(filters.get("offset") ?? filters.get("agent_offset"));
  const requestedOffset =
    Number.isSafeInteger(offset) && offset > 0
      ? Math.floor(offset / pendingPageSize) * pendingPageSize
      : 0;
  const location =
    filters.get("location") ||
    (applicationView ? filters.get("destination") : "") ||
    "";
  const statusFilter =
    rawStatus === "rejected" ||
    rawStatus === "saved" ||
    (applicationView && section === "submitted" && rawStatus !== "submitted")
      ? ""
      : rawStatus;
  const includeHistorical = filters.get("history") === "true";
  const earlierQueuesAvailable = applicationView && !removedView;
  const boardFilterCount = [
    location,
    statusFilter && !(section === "submitted" && statusFilter === "submitted"),
    employerScope,
  ].filter(Boolean).length;
  const activeFilterCount =
    boardFilterCount + Number(earlierQueuesAvailable && includeHistorical);
  const hasActiveFilters = Boolean(query.trim() || boardFilterCount);
  const requestedPanel = filters.get("panel");
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [ranking, setRanking] = useState<RankingState>({
    key: "",
    profileId: "",
    rows: [],
    error: "",
  });
  const selectedId =
    requestedRoleId ||
    ((filters.get("assessment_profile") ?? "") === profileId
      ? filters.get("opportunity") || ""
      : "");
  const currentRoute = useRef({ queryString, profileId });
  const roleVisit = useRef<object | null>(null);
  const openedFromShortlist = useRef(false);
  const closingWithBack = useRef(false);
  useLayoutEffect(() => {
    currentRoute.current = { queryString, profileId };
  }, [queryString, profileId]);
  useLayoutEffect(() => {
    roleVisit.current = {};
    return () => {
      roleVisit.current = null;
    };
  }, [selectedId, profileId, state._workspace.path]);
  const replaceQuery = useCallback(
    (
      next: URLSearchParams,
      mode: "replace" | "filter" | "open" = "replace",
    ) => {
      startTransition(() => {
        setOptimisticQuery(next.toString());
        const href = `/discover/${next.size ? `?${next}` : ""}`;
        // Apply shortlist filters before pushing the role entry so immediate
        // Back or Escape returns to the board with its filters intact.
        if (mode === "filter") window.history.replaceState(null, "", href);
        else if (mode === "open")
          window.history.pushState({ [shortlistHistoryKey]: true }, "", href);
        else replace(href, { scroll: false });
      });
    },
    [replace, setOptimisticQuery],
  );
  const setSelectedId = useCallback(
    (id: string, guardChecked = false, openFromShortlist = false) => {
      // Keep the close callback stable so navigation within the inspector does
      // not rerun its initial-focus effect or reopen the native mobile dialog.
      if (!guardChecked && !canLeave()) return false;
      const current = currentRoute.current;
      const next = new URLSearchParams(current.queryString);
      if (id) {
        next.set("opportunity", id);
        next.set("assessment_profile", current.profileId);
        next.delete("application");
        next.delete("panel");
      } else {
        next.delete("opportunity");
        next.delete("assessment_profile");
        next.delete("application");
        next.delete("panel");
      }
      if (openFromShortlist) openedFromShortlist.current = true;
      replaceQuery(next, openFromShortlist ? "open" : "replace");
      return true;
    },
    [replaceQuery, canLeave],
  );
  const closeRemovalReason = removal.closeReason;
  const [saveError, setSaveError] = useState("");
  const [failedAdmission, setFailedAdmission] = useState<{
    jobId: string;
    blocker: ApplicationBlocker;
  }>();
  const [retryAdmissionId, setRetryAdmissionId] = useState("");
  const saving = useRef(new Set<string>());
  const saveErrorNotice = useRef<HTMLDivElement>(null);
  const compactToolbar = useSyncExternalStore(
    subscribeToToolbarWidth,
    () => window.matchMedia(compactToolbarQuery).matches,
    () => false,
  );
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const showSearch = !compactToolbar || mobileSearchOpen || Boolean(query);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const filterDisclosure = useRef<HTMLDetailsElement>(null);
  const toolsTrigger = useRef<HTMLButtonElement>(null);
  const toolsPanel = useRef<HTMLDivElement>(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  useEffect(() => {
    if (!compactToolbar) return;
    const closeOutsideDisclosures = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const filters = filterDisclosure.current;
      if (filters?.open && !filters.contains(target)) filters.open = false;
      if (
        mobileToolsOpen &&
        !toolsTrigger.current?.contains(target) &&
        !toolsPanel.current?.contains(target)
      ) {
        setMobileToolsOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutsideDisclosures);
    return () =>
      document.removeEventListener("pointerdown", closeOutsideDisclosures);
  }, [compactToolbar, mobileToolsOpen]);
  const employerFilter = useRef<HTMLButtonElement>(null);
  const previousEmployerScope = useRef("");
  const submittedStage = useRef<HTMLButtonElement>(null);
  const focusSubmittedStage = useRef(false);
  useLayoutEffect(() => {
    if (
      !applicationView ||
      section !== "submitted" ||
      !focusSubmittedStage.current
    )
      return;
    focusSubmittedStage.current = false;
    submittedStage.current?.focus();
  }, [applicationView, section]);
  const opener = useRef<HTMLButtonElement | null>(null);
  const cardButtons = useRef(new Map<string, HTMLButtonElement>());
  const triageFocus = useRef<{
    adjacentId: string;
    pressed: Element | null;
    disappearingCard: Element | null;
    fallbackToRemoved: boolean;
  } | null>(null);
  const discoverScreen = useRef<HTMLDivElement>(null);
  const mobile = useMobileInspector();
  const profile = state.profiles.find((item) => item.id === profileId);
  const priorities = profile?.locations.length
    ? profile.locations
    : state._workspace.preferred_locations;
  // Queue, removal and source link changes leave the current matching intact.
  const rankInput = JSON.stringify({
    profile,
    facts: state.facts,
    jobs: state.jobs.map((job) => ({
      ...job,
      saved: undefined,
      removals: undefined,
      careers_url: undefined,
      matched_skill_evidence: undefined,
      hiring_employer_verified: undefined,
      application_blocker: undefined,
      pending_blocker: undefined,
      company: undefined,
    })),
  });
  const requestKey = `${profileId}:${attempt}:${rankInput}`;
  const workspacePath = state._workspace.path;
  const cached =
    attempt === 0
      ? cachedRanking(client, workspacePath, profileId, rankInput)
      : undefined;
  const currentRanking =
    ranking.key !== requestKey && cached
      ? { key: requestKey, profileId, rows: cached, error: "" }
      : ranking;
  const loading =
    !searching && view === "jobs" && Boolean(profile) && currentRanking.key !== requestKey;
  const needsRanking = !applicationView || (searching && Boolean(selectedId));
  useEffect(() => {
    if (!profileId || !needsRanking) return;
    let active = true;
    loadRanking(client, workspacePath, profileId, rankInput, attempt > 0).then(
      (rows) => {
        if (active) setRanking({ key: requestKey, profileId, rows, error: "" });
      },
      (error: unknown) => {
        if (active)
          setRanking((previous) => ({
            key: requestKey,
            profileId,
            rows: previous.profileId === profileId ? previous.rows : [],
            error: errorMessage(error),
          }));
      },
    );
    return () => {
      active = false;
    };
  }, [
    client,
    workspacePath,
    profileId,
    rankInput,
    requestKey,
    attempt,
    needsRanking,
  ]);

  const rows = (
    currentRanking.profileId === profileId ? currentRanking.rows : []
  ).flatMap((row) => {
    const latest = latestJobs.get(row.job.id);
    return latest
      ? [
          {
            ...row,
            job: {
              ...row.job,
              ...latest,
              prior_application: latest.prior_application,
              matched_skill_evidence: latest.matched_skill_evidence,
            },
          },
        ]
      : [];
  });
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
  const listingIds = new Set(state.jobs.map(({ id }) => id));
  const pendingRole = (job: Job) =>
    listingIds.has(job.id) &&
    !currentRemoval(job) &&
    !(client.preview && job.demo_active) &&
    !hasRecordedSubmission(applications.get(job.id), job) &&
    !job.company?.submitted_vacancy;
  const pending = new Map(
    [...latestJobs].filter(([, job]) => Boolean(job.saved) && pendingRole(job)),
  );
  const assessedById = new Map(rows.map((row) => [row.job.id, row]));
  const discoveryRows = [
    ...rows.filter(({ job }) => pendingRole(job)),
    ...state.jobs.flatMap(({ id }) => {
      const job = latestJobs.get(id)!;
      return !assessedById.has(id) && pendingRole(job)
        ? [unassessedRole(job)]
        : [];
    }),
  ];
  const applicationRows = (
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
      (job) => rows.find((row) => row.job.id === job.id) || unassessedRole(job),
    );
  const incomingRows = discoveryRows.filter(({ job }) => !job.saved);
  const searchResults = searching
    ? searchOpportunities(query, {
        jobs: incomingRows.map(({ job }) => job),
        "to-apply": pending.values(),
        applications: searchableApplications.values(),
        removed: removedRows.map(({ job }) => job),
      })
    : undefined;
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
  const filteredRows = filterOpportunities(
    scopedRows,
    {
      query,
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
        (!client.preview || job.demo_new !== false);
    return app?.status === statusFilter;
  });
  const pendingOffset = agentTools
    ? Math.min(
        requestedOffset,
        Math.max(
          0,
          Math.floor((filteredRows.length - 1) / pendingPageSize) *
            pendingPageSize,
        ),
      )
    : 0;
  const visible = searchResults
    ? [...searchResults.matches.values()]
        .filter(({ sources }) => searchScope === "all" || sources.includes(searchScope))
        .map(({ job }) => assessedById.get(job.id) || unassessedRole(job))
    : agentTools
      ? filteredRows.slice(pendingOffset, pendingOffset + pendingPageSize)
      : filteredRows;
  const reviews = new Map<string, CompanyBestMatches["picks"]>(
    view === "jobs" && !searching && !removedView
      ? state.company_best_matches?.filter((review) => review.profile_id === profileId)
        .map((review) => [`employer:${review.employer_id}`, review.picks])
      : [],
  );
  const reviewStatuses = new Map(
    view === "jobs" && !searching && !removedView && !client.preview
      ? state.company_highlight_reviews?.filter((review) => review.profile_id === profileId)
        .map((review) => [`employer:${review.employer_id}`, review.status])
      : [],
  );
  const [completedRefresh, setCompletedRefresh] = useState(0);
  if (currentRanking.key === requestKey && completedRefresh !== attempt)
    setCompletedRefresh(attempt);
  const reviewScope = JSON.stringify([
    workspacePath,
    profileId,
    view,
    section,
    removedView,
    query,
    searchScope,
    location,
    statusFilter,
    employerScope,
    includeHistorical,
    requestedOffset,
    completedRefresh,
  ]);
  const rankedGroups = groupOpportunities(loading && !rows.length ? [] : visible).map((group) => {
    const rowsById = new Map(group.roles.map((row) => [row.job.id, row]));
    const picks = new Map<string, string>();
    const recommended = (reviews.get(group.id) ?? []).flatMap(({ job_id, reason }) => {
      const row = rowsById.get(job_id);
      if (!row?.job.hiring_employer_verified) return [];
      picks.set(job_id, reason);
      return [row];
    });
    return {
      ...group,
      picks,
      roles: [...recommended, ...group.roles.filter(({ job }) => !picks.has(job.id))],
      stackEmployer: view === "jobs" && !searching
        ? group.roles.find(({ job }) => stacksAtPendingLimit(job))?.job.company?.id
        : undefined,
    };
  });
  const groups = useReviewOrder(rankedGroups, reviewScope);
  const navigationRows = groups.flatMap(({ roles }) => roles);
  const selectedRow = visible.find((row) => row.job.id === selectedId);
  const assessedRow = assessedById.get(selectedId);
  const selectedJob = latestJobs.get(selectedId);
  const selected =
    selectedRow ||
    (selectedJob &&
    (requestedApplication ||
      removal.feedback?.job.id === selectedId ||
      searchResults?.matches.has(selectedId) ||
      (view === "jobs" && pendingRole(selectedJob) &&
        (selectedJob.saved || Boolean(selectedJob.pending_blocker || failedAdmission?.jobId === selectedId))) ||
      (toApplyView &&
        (pending.has(selectedId) || Boolean(savedOverrides[selectedId]?.pending))) ||
      (applicationView && !removedView && !currentRemoval(selectedJob)) ||
      recentSubmission?.binding.job_id === selectedId ||
      hasRecordedSubmission(applications.get(selectedId), selectedJob))
      ? assessedRow || unassessedRole(selectedJob)
      : undefined);
  const assessmentAvailable = Boolean(assessedRow);
  const hasListingRecord = listingIds.has(selectedId);
  const selectedApplication =
    requestedApplication ||
    (selected ? applications.get(selected.job.id) : undefined);
  const selectedPendingBlocker =
    selected && !selected.job.saved && pendingRole(selected.job)
      ? selected.job.pending_blocker ??
        (failedAdmission?.jobId === selected.job.id ? failedAdmission.blocker : undefined)
      : undefined;
  const selectedRestriction = selected && displayedBlocker(selected.job, selectedPendingBlocker);
  const selectedDraft = Boolean(
    selectedApplication &&
    ["draft", "reviewed"].includes(selectedApplication.status),
  );
  const submission =
    recentSubmission?.binding.job_id === selectedId
      ? recentSubmission
      : undefined;
  const submitted = Boolean(
    submission || hasRecordedSubmission(selectedApplication, selected?.job),
  );
  const panel: RolePanel =
    requestedPanel === "overview" ||
    requestedPanel === "documents" ||
    requestedPanel === "activity" ||
    requestedPanel === "files"
      ? requestedPanel
      : selectedApplication
        ? "documents"
        : "overview";
  const expandedApplication = Boolean(
    selectedApplication && panel !== "overview",
  );
  const openPanel = (value: RolePanel) => {
    const next = new URLSearchParams(queryString);
    next.set("panel", value);
    replaceQuery(next);
  };
  const prepareApplication = async () => {
    const visit = roleVisit.current;
    const response = await client.action<
      Application | { application: Application }
    >("local-package", { profile_id: profileId, job_id: selectedId });
    const application =
      "application" in response ? response.application : response;
    if (!application?.id || application.job_id !== selectedId)
      throw new Error("The app could not open the prepared CV.");
    if (visit === roleVisit.current) {
      setPreparedVersion({ workspace: workspacePath, application });
      const next = new URLSearchParams(currentRoute.current.queryString);
      next.set("application", application.id);
      next.set("panel", "documents");
      replaceQuery(next);
    }
    void refresh().catch(() => {
      // The exact version was returned by preparation; workspace refresh can retry.
    });
  };
  const openVersion = (
    application: Application,
    nextPanel: RolePanel = "documents",
  ) => {
    if (!canLeave()) return;
    const next = new URLSearchParams(queryString);
    next.set("application", application.id);
    next.set("panel", nextPanel);
    if (applicationView && !searching)
      next.set(
        "section",
        applicationSection(
          application,
          latestJobs.get(applicationRoleId(application)),
        ),
      );
    replaceQuery(next);
  };
  const recordSubmission = (attempt: SubmissionAttempt) => {
    const current = new URLSearchParams(currentRoute.current.queryString);
    const activeJob =
      current.get("opportunity") ||
      (current.get("application") === selectedApplication?.id
        ? selectedId
        : "");
    if (activeJob !== attempt.binding.job_id) return;
    setRecentSubmission(attempt);
    if (!attempt.document_application_id && attempt.self_apply_request) {
      current.delete("application");
      current.set("panel", "overview");
    } else {
      current.set(
        "application",
        attempt.document_application_id || attempt.application_id,
      );
      current.set("panel", "documents");
    }
    current.set("opportunity", attempt.binding.job_id);
    current.set("assessment_profile", profileId);
    if (!searching) {
      current.set("view", "applications");
      current.set("section", "submitted");
      current.delete("status");
    }
    replaceQuery(current);
  };
  const inspectorOpen = Boolean(selected);
  useEffect(() => {
    if (
      !searching && employerScope &&
      employerScope !== previousEmployerScope.current &&
      !selectedId
    )
      employerFilter.current?.focus({ preventScroll: true });
    previousEmployerScope.current = employerScope;
  }, [employerScope, searching, selectedId]);
  const selectedIndex = navigationRows.findIndex(
    (row) => row.job.id === selectedId,
  );
  const error =
    needsRanking && currentRanking.key === requestKey
      ? currentRanking.error
      : "";
  const showBoard = (!loading || rows.length > 0) && visible.length > 0;
  const boardGroups =
    showBoard || inspectorOpen
      ? JSON.stringify(
          groups.map(({ id, roles }) => [id, roles.map(({ job }) => job.id)]),
        )
      : "";
  useEffect(() => {
    const intent = triageFocus.current;
    if (!intent) return;
    // Outside controls stay inert until the native details dialog has closed.
    // Consume focus only after the matching optimistic board/selection commits.
    if (mobile && inspectorOpen) return;
    const frame = requestAnimationFrame(() => {
      if (triageFocus.current !== intent) return;
      const focused = document.activeElement;
      if (
        focused !== intent.pressed &&
        !intent.disappearingCard?.contains(focused) &&
        focused !== document.body &&
        focused instanceof HTMLElement &&
        focused.isConnected &&
        (focused.tabIndex >= 0 || focused.hasAttribute("tabindex"))
      ) {
        triageFocus.current = null;
        return;
      }
      const target =
        cardButtons.current.get(intent.adjacentId) ||
        (searching && searchInput.current) ||
        (intent.fallbackToRemoved &&
          document.querySelector<HTMLButtonElement>(
            ".discover-removed-filter[aria-pressed]",
          )) ||
        document.querySelector<HTMLButtonElement>(
          '.discover-views button[aria-pressed="true"]',
        );
      target?.focus({ preventScroll: true });
      if (document.activeElement === target) triageFocus.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [
    boardGroups,
    inspectorOpen,
    mobile,
    selectedId,
    searching,
    removal.feedback?.removalId,
  ]);

  const board = useBoardLayout(reviewScope, animateInteractions);

  useEffect(() => {
    const animations = bookmarkAnimations.current;
    if (!animateInteractions) {
      animations.forEach((animation) => animation.cancel());
      animations.clear();
    }
    return () => {
      animations.forEach((animation) => animation.cancel());
      animations.clear();
    };
  }, [animateInteractions]);

  useLayoutEffect(() => {
    const screen = discoverScreen.current;
    if (!screen || !inspectorOpen || mobile) return;

    const measure = () => {
      // Leave a gutter below the pane even before scrolling.
      const top = Math.max(
        16,
        screen.getBoundingClientRect().top + window.scrollY,
      );
      const offset = `${Math.ceil(top)}px`;
      if (screen.style.getPropertyValue("--discover-pane-offset") !== offset)
        screen.style.setProperty("--discover-pane-offset", offset);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    for (
      let branch: Element | null = screen;
      branch && branch !== document.body;
      branch = branch.parentElement
    ) {
      for (
        let sibling = branch.previousElementSibling;
        sibling;
        sibling = sibling.previousElementSibling
      )
        observer?.observe(sibling);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      screen.style.removeProperty("--discover-pane-offset");
    };
  }, [inspectorOpen, mobile]);

  useEffect(() => {
    if (inspectorOpen && !mobile)
      cardButtons.current
        .get(selectedId)
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selectedId, inspectorOpen, mobile]);

  useEffect(() => {
    if (saveError && (!inspectorOpen || !mobile))
      saveErrorNotice.current?.focus({ preventScroll: true });
  }, [saveError, inspectorOpen, mobile]);

  const restoreShortlistFocus = useCallback(() => {
    return window.setTimeout(() => {
      if (opener.current?.isConnected) {
        opener.current.scrollIntoView?.({
          block: "nearest",
          inline: "nearest",
        });
        opener.current.focus({ preventScroll: true });
      } else {
        (searchInput.current?.closest("[data-searching=true]")
          ? searchInput.current
          : document.querySelector<HTMLButtonElement>(
            '.discover-views button[aria-pressed="true"]',
          ))?.focus({ preventScroll: true });
      }
    }, 0);
  }, []);
  const closeInspector = useCallback(() => {
    if (closingWithBack.current) return true;
    if (!canLeave()) return false;
    if (openedFromShortlist.current) {
      closingWithBack.current = true;
      back();
    } else {
      setSelectedId("", true);
      restoreShortlistFocus();
    }
    closeRemovalReason();
    return true;
  }, [
    back,
    canLeave,
    setSelectedId,
    closeRemovalReason,
    restoreShortlistFocus,
  ]);

  useEffect(() => {
    const guardShortlistBack = (event: PopStateEvent) => {
      const url = new URL(window.location.href);
      if (url.pathname !== "/discover/") return;
      if (
        url.searchParams.has("opportunity") ||
        url.searchParams.has("application")
      ) {
        openedFromShortlist.current =
          event.state?.[shortlistHistoryKey] === true;
        closingWithBack.current = false;
        return;
      }
      if (!openedFromShortlist.current) return;
      if (closingWithBack.current || canLeave()) {
        closingWithBack.current = true;
      } else {
        event.stopImmediatePropagation();
        window.history.forward();
      }
    };
    return registerHistoryGuard(guardShortlistBack);
  }, [canLeave, registerHistoryGuard]);

  useLayoutEffect(() => {
    if (!inspectorOpen || closingWithBack.current) return;
    const historyState = window.history.state;
    if (historyState?.[shortlistHistoryKey] === true) {
      openedFromShortlist.current = true;
    } else if (openedFromShortlist.current) {
      // Activity, Documents, and version changes can replace this same entry.
      // Keep its shortlist ownership alongside the router's history metadata.
      window.history.replaceState(
        { ...historyState, [shortlistHistoryKey]: true },
        "",
      );
    }
  }, [inspectorOpen, params]);

  useLayoutEffect(() => {
    if (inspectorOpen || !openedFromShortlist.current) return;
    const returnedWithBack = closingWithBack.current;
    openedFromShortlist.current = false;
    closingWithBack.current = false;
    closeRemovalReason();
    // Triage and filter changes have their own focus target. Restoring the
    // original opener here can focus a card that is about to disappear.
    if (!returnedWithBack) return;
    const restore = restoreShortlistFocus();
    return () => window.clearTimeout(restore);
  }, [inspectorOpen, closeRemovalReason, restoreShortlistFocus]);

  const updateFilters = (values: Record<string, string>, searchControl = false) => {
    if (!canLeave()) return false;
    const next = new URLSearchParams(queryString);
    if (values.view) {
      next.delete("removed");
      next.delete("section");
      next.delete("status");
      next.delete("employer");
    }
    if (!searchControl) {
      if (!Object.hasOwn(values, "offset")) next.delete("offset");
      next.delete("agent_offset");
    }
    if (location) next.set("location", location);
    next.delete("destination");
    if (values.section) next.delete("removed");
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    next.delete("opportunity");
    next.delete("assessment_profile");
    next.delete("application");
    next.delete("panel");
    if (next.toString() !== routeQuery) replaceQuery(next, "filter");
    return true;
  };
  const updateSearch = (value: string, scope: OpportunitySearchScope = searchScope) =>
    updateFilters(
      { q: value, source: value.trim() && scope !== "all" ? scope : "" },
      true,
    );
  const focusSearchControl = () => {
    (showSearch ? searchInput.current : searchTrigger.current)?.focus({
      preventScroll: true,
    });
  };
  const clearFilters = () => {
    if (
      updateFilters({
        q: "",
        location: "",
        status: "",
        employer: "",
      })
    )
      focusSearchControl();
  };
  const closeSearch = () => {
    if (query && !updateSearch("")) return;
    setMobileSearchOpen(false);
    searchTrigger.current?.focus({ preventScroll: true });
  };
  const openSearch = () => {
    if (filterDisclosure.current) filterDisclosure.current.open = false;
    setMobileToolsOpen(false);
    // Focus within the activation event so Safari can open the software keyboard.
    flushSync(() => setMobileSearchOpen(true));
    searchInput.current?.focus({ preventScroll: true });
  };
  const showMoreActions = !applicationView;
  const moreActionsVisible = !compactToolbar || mobileToolsOpen;
  const refreshMatches = () => setAttempt((value) => value + 1);

  const scheduleTriageFocus = (
    adjacent: RankedJob | undefined,
    pressed: Element | null,
    jobId: string,
    fallbackToRemoved = true,
  ) => {
    triageFocus.current = {
      adjacentId: adjacent?.job.id || "",
      pressed,
      disappearingCard:
        cardButtons.current.get(jobId)?.closest(".discover-card") || null,
      fallbackToRemoved,
    };
  };
  const removeJob = async (job: Job) => {
    if (!canLeave()) return;
    const index = navigationRows.findIndex((row) => row.job.id === job.id);
    const eligible = (row: RankedJob) => row.job.id !== job.id;
    const adjacent =
      navigationRows.slice(index + 1).find(eligible) ||
      navigationRows.slice(0, index).reverse().find(eligible);
    const pressed = document.activeElement;
    if (
      !pressed?.closest(".discover-inspector") ||
      (selectedId === job.id && !adjacent)
    )
      scheduleTriageFocus(adjacent, pressed, job.id);
    let task: Promise<boolean> = Promise.resolve(false);
    startTransition(() => {
      if (selectedId === job.id) {
        setSelectedId(adjacent?.job.id || "", true);
      }
      task = removal.remove(job);
    });
    await task;
  };
  const restoreJob = async (job: Job) => {
    if (!canLeave()) return;
    const index = navigationRows.findIndex((row) => row.job.id === job.id);
    const adjacent = navigationRows[index + 1] || navigationRows[index - 1];
    const pressed = document.activeElement;
    const leavesView = searching ? searchScope === "removed" : removedView;
    if (leavesView && (!pressed?.closest(".discover-inspector") || !adjacent))
      scheduleTriageFocus(adjacent, pressed, job.id);
    startTransition(() => {
      if (leavesView && selectedId === job.id) {
        setSelectedId(adjacent?.job.id || "", true);
      }
      void removal.restore(job);
    });
  };
  const addRemovalReason = (job: Job, event: JobRemoval) => {
    removal.addReason(job, event);
    if (!inspectorOpen)
      requestAnimationFrame(() => {
        document
          .querySelector<HTMLTextAreaElement>(
            ".discover-removal-inline .removal-reason-editor textarea",
          )
          ?.focus();
      });
  };
  const removalNotice = <RemovalNotice
    feedback={removal.feedback}
    onUndo={() => {
      const item = removal.feedback;
      const job = item && latestJobs.get(item.job.id);
      const event = job?.removals?.find(
        (event) => event.id === item?.removalId,
      );
      if (job && event) void removal.restore(job, event);
    }}
    onAddReason={() => {
      const item = removal.feedback;
      const job = item && latestJobs.get(item.job.id);
      const event = job?.removals?.find(
        (event) => event.id === item?.removalId,
      );
      if (job && event) addRemovalReason(job, event);
    }}
    onRetryRemoval={() => { void removal.retry(); }}
    onDismiss={removal.dismiss}
    onNoticeInteractionChange={removal.setFeedbackHeld}
  />;
  const removalRecovery = (
    <RemovalRecovery failure={removal.failure} dismiss={removal.dismissFailure} />
  );
  const removalEditor = (
    <RemovalFeedback
      editor={removal.editor}
      onChangeReason={removal.changeReason}
      onSaveReason={() => {
        void removal.saveReason().then((saved) => {
          if (saved) notify?.("Removal reason saved.");
        });
      }}
      onCloseReason={removal.closeReason}
    />
  );

  const saveJob = async (
    id: string,
    saved: boolean,
    button?: HTMLButtonElement,
    confirmed = false,
  ) => {
    const job = latestJobs.get(id);
    const blocked =
      job?.pending_blocker ??
      (failedAdmission?.jobId === id ? failedAdmission.blocker : undefined);
    if (saved && blocked && !confirmed) {
      if (canResolveCompanyBlocker(blocked) &&
        (selectedId === id || setSelectedId(id, false, !inspectorOpen))) {
        opener.current = cardButtons.current.get(id) || null;
        setRetryAdmissionId(id);
      }
      return;
    }
    const leavingPending = searching ? searchScope === "to-apply" : toApplyView;
    const leavesView = searching
      ? (saved ? searchScope === "jobs" : leavingPending)
      : !applicationView && saved !== toApplyView;
    if (
      saving.current.has(id) ||
      (leavesView &&
        leavingPending &&
        selectedId === id &&
        !requestedApplication &&
        !canLeave())
    )
      return;
    saving.current.add(id);
    if (leavesView && (!saved || button?.closest(".discover-card"))) {
      const index = navigationRows.findIndex((row) => row.job.id === id);
      if (index >= 0)
        scheduleTriageFocus(
          navigationRows[index + 1] || navigationRows[index - 1],
          button || null,
          id,
          false,
        );
    }
    setSaveError("");
    setFailedAdmission((current) => current?.jobId === id ? undefined : current);
    const previousChoice = savedOverrides[id];
    setSavedChoices((previous) => ({
      ...previous,
      [id]: { saved, pending: true },
    }));
    try {
      const receipt = await client.action<{ id: string; saved: boolean }>(
        "save-job", { id, saved },
      );
      if (!isCurrentWorkspace(workspacePath)) throw new WorkspaceChangedError();
      if (receipt?.id !== id || receipt.saved !== saved)
        throw new Error("The workspace could not confirm your To apply choice.");
      void refresh((refreshRead) => {
        if (mounted.current)
          setSavedChoices((previous) => ({
            ...previous,
            [id]: { saved, pending: false, refreshRead },
          }));
      }).catch(() => {
        // The provider reports refresh errors; the save receipt is still valid.
      });
      notify?.(saved ? "Role added to To apply." : "Role removed from To apply.");
      if (!mounted.current) return;
      if (saved) {
        setRetryAdmissionId((current) => (current === id ? "" : current));
      }
      const icon = button?.querySelector("svg");
      if (
        motionAllowed.current &&
        button?.dataset.opportunityId === id &&
        icon?.isConnected &&
        typeof icon.animate === "function"
      ) {
        const animation = icon.animate(
          saved
            ? [
                { transform: "scale(1) rotate(0deg)" },
                { transform: "scale(.76) rotate(-14deg)", offset: 0.22 },
                { transform: "scale(1.18) rotate(6deg)", offset: 0.6 },
                { transform: "scale(1) rotate(0deg)" },
              ]
            : [
                { transform: "translateY(0) scale(1)", opacity: 1 },
                {
                  transform: "translateY(-3px) scale(.84)",
                  opacity: 0.55,
                  offset: 0.35,
                },
                { transform: "translateY(0) scale(1)", opacity: 1 },
              ],
          { duration: saved ? 360 : 240, easing: "cubic-bezier(.16,1,.3,1)" },
        );
        bookmarkAnimations.current.add(animation);
        void animation.finished
          .catch(() => {})
          .finally(() => bookmarkAnimations.current.delete(animation));
      }
    } catch (error) {
      if (mounted.current)
        setSavedChoices((previous) => {
          const next = { ...previous };
          if (previousChoice) next[id] = previousChoice;
          else delete next[id];
          return next;
        });
      if (error instanceof WorkspaceChangedError || !isCurrentWorkspace(workspacePath)) return;
      const message = errorMessage(error);
      if (mounted.current && saved && error instanceof ApiResponseError && error.code) {
        const blocker = { code: error.code, message };
        setFailedAdmission({ jobId: id, blocker });
        if (canResolveCompanyBlocker(blocker) && selectedId === id)
          setRetryAdmissionId(id);
        void refresh()
          .then(() => {
            setFailedAdmission((current) =>
              current?.jobId === id ? undefined : current,
            );
          })
          .catch(() => {});
      }
      if (mounted.current) setSaveError(message);
      notify?.(message, "error");
    } finally {
      saving.current.delete(id);
    }
  };

  const moveSelection = (index: number) => {
    const row = navigationRows[index];
    if (!row) return;
    if (setSelectedId(row.job.id)) {
      opener.current = cardButtons.current.get(row.job.id) || null;
      setMotionRevision((value) => value + 1);
    }
  };

  const earlierQueuesFilter = earlierQueuesAvailable && (
    <Check
      name="history"
      label="Include earlier review queues"
      checked={includeHistorical}
      onChange={(event) =>
        updateFilters({ history: String(event.target.checked) })
      }
    />
  );
  const searchForm = (
    <form
      className="discover-local-search"
      id="discover-search-form"
      action="/discover/"
      method="get"
      role="search"
      aria-label="Filter opportunities"
      onSubmit={(event) => {
        event.preventDefault();
        updateSearch(query);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || (!query && !compactToolbar)) return;
        event.preventDefault();
        event.stopPropagation();
        if (query) {
          if (compactToolbar) setMobileSearchOpen(true);
          if (updateSearch(""))
            searchInput.current?.focus({ preventScroll: true });
        } else {
          closeSearch();
        }
      }}
    >
      <Search size={18} aria-hidden="true" />
      <label className="visually-hidden" htmlFor="discover-role-search">
        Filter roles
      </label>
      <input
        ref={searchInput}
        id="discover-role-search"
        name="q"
        type="search"
        value={query}
        onChange={(event) => updateSearch(event.target.value)}
        placeholder="Search all roles"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            if (compactToolbar) setMobileSearchOpen(true);
            if (updateSearch(""))
              searchInput.current?.focus({ preventScroll: true });
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
      <input type="hidden" name="view" value={view} />
      {employerScope && (
        <input type="hidden" name="employer" value={employerScope} />
      )}
      {location && <input type="hidden" name="location" value={location} />}
      {statusFilter && (
        <input type="hidden" name="status" value={statusFilter} />
      )}
    </form>
  );
  const desktopInspector = inspectorOpen && !mobile;
  return (
    <div
      ref={discoverScreen}
      className={`discover-screen${desktopInspector ? " has-desktop-inspector" : ""}${desktopInspector && expandedApplication ? " has-workbench" : ""}`}
      data-interaction-motion={animateInteractions ? "on" : "off"}
      data-searching={searching}
    >
      <div className="discover-results">
        <div
          className="discover-controls"
          onKeyDown={(event) => {
            if (
              !compactToolbar ||
              !mobileToolsOpen ||
              event.defaultPrevented ||
              event.key !== "Escape" ||
              (event.target instanceof Element &&
                event.target.closest("dialog[open]"))
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            setMobileToolsOpen(false);
            toolsTrigger.current?.focus({ preventScroll: true });
          }}
        >
          {!compactToolbar && searchForm}
          {(!searching || compactToolbar) && (
            <div className="discover-toolbar">
              <div
                className="discover-views nav-hover-group"
                role="group"
                aria-label="Opportunity views"
              >
                {(
                  [
                    ["jobs", "Jobs"],
                    ["to-apply", "To apply"],
                    ["applications", "Applications"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="discover-view-button nav-item"
                    aria-pressed={view === value}
                    onClick={() => {
                      if (
                        updateFilters(
                          searching
                            ? { view: value, q: "", source: "" }
                            : { view: value },
                        )
                      ) {
                        setMobileSearchOpen(false);
                        setMobileToolsOpen(false);
                        if (filterDisclosure.current)
                          filterDisclosure.current.open = false;
                      }
                    }}
                  >
                    <span className="nav-label">{label}</span>
                  </button>
                ))}
                <NavHover />
              </div>
              {!compactToolbar && !applicationView && !removedView && (
                <Action
                  className="discover-refresh"
                  previewAllowed
                  disabled={loading}
                  run={async () => refreshMatches()}
                >
                  <RefreshCw size={15} />
                  Refresh matches
                </Action>
              )}
              <div className="discover-toolbar-actions">
                {compactToolbar && (
                  <button
                    ref={searchTrigger}
                    type="button"
                    className="discover-search-trigger"
                    aria-label={showSearch ? "Close search" : "Search"}
                    aria-expanded={showSearch}
                    aria-controls={
                      showSearch ? "discover-search-form" : undefined
                    }
                    onClick={showSearch ? closeSearch : openSearch}
                  >
                    {showSearch ? (
                      <X aria-hidden="true" />
                    ) : (
                      <Search aria-hidden="true" />
                    )}
                  </button>
                )}
                <details
                  ref={filterDisclosure}
                  className="discover-filters"
                  onToggle={(event) => {
                    if (event.currentTarget.open) setMobileToolsOpen(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape" || !event.currentTarget.open)
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                  }}
                >
                  <summary
                    aria-label={
                      activeFilterCount
                        ? `Filters (${activeFilterCount} active)`
                        : "Filters"
                    }
                  >
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span
                        className="discover-filter-count"
                        aria-hidden="true"
                      >
                        {activeFilterCount}
                      </span>
                    )}
                  </summary>
                  <div className="discover-filter-panel">
                    {!applicationView && (
                      <Select
                        label="Opportunity state"
                        value={removedView ? "removed" : "available"}
                        options={[
                          ["available", "Available roles"],
                          ["removed", "Removed roles"],
                        ]}
                        onChange={(event) =>
                          updateFilters({
                            view:
                              event.target.value === "removed"
                                ? "applications"
                                : "jobs",
                            section:
                              event.target.value === "removed" ? "removed" : "",
                          })
                        }
                      />
                    )}
                    {!applicationView && profile && (
                      <Select
                        label="Profile"
                        aria-label="Search profile"
                        value={profileId}
                        options={state.profiles.map((item) => [
                          item.id,
                          item.name,
                        ])}
                        onChange={(event) => {
                          if (setSelectedId(""))
                            selectProfile(event.target.value);
                        }}
                      />
                    )}
                    <Select
                      label="Location"
                      value={location}
                      options={[
                        ["", "All locations"],
                        ...locations.map((city) => [city, city] as const),
                      ]}
                      onChange={(event) =>
                        updateFilters({ location: event.target.value })
                      }
                    />
                    {(!applicationView || section !== "submitted") && (
                      <Select
                        label="Application status"
                        value={statusFilter}
                        options={[
                          ["", "Any status"],
                          ["new", "New"],
                          ["draft", "Draft"],
                          ["reviewed", "Reviewed"],
                          ["submitted", "Submitted"],
                        ]}
                        onChange={(event) => {
                          const status = event.target.value;
                          if (status === "submitted" && !removedView) {
                            const disclosure =
                              event.currentTarget.closest("details");
                            focusSubmittedStage.current = true;
                            const changed = updateFilters(
                              applicationView
                                ? { status, section: "submitted" }
                                : {
                                    status,
                                    view: "applications",
                                    section: "submitted",
                                  },
                            );
                            if (changed && disclosure) disclosure.open = false;
                            if (!changed) focusSubmittedStage.current = false;
                          } else {
                            updateFilters({ status });
                          }
                        }}
                      />
                    )}
                    {compactToolbar && earlierQueuesFilter}
                    <Link href="/search/">
                      Manage profiles and job sources <ArrowUpRight size={14} />
                    </Link>
                  </div>
                </details>
                {compactToolbar && showMoreActions && (
                  <button
                    ref={toolsTrigger}
                    type="button"
                    className="discover-tools-trigger"
                    aria-label="More actions"
                    aria-expanded={mobileToolsOpen}
                    aria-controls={
                      searching ? undefined : "discover-secondary-actions"
                    }
                    onClick={() => {
                      if (filterDisclosure.current)
                        filterDisclosure.current.open = false;
                      setMobileToolsOpen(!mobileToolsOpen);
                    }}
                  >
                    <Ellipsis aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}
          {compactToolbar && showSearch && searchForm}
          {searchResults && (
            <div
              className="discover-search-sources"
              role="group"
              aria-label="Search sources"
            >
              {opportunitySearchSources.map(([source, label]) => (
                <button
                  key={source}
                  type="button"
                  aria-pressed={searchScope === source}
                  onClick={() => updateSearch(query, source)}
                >
                  {label} <span>{searchResults.counts[source]}</span>
                </button>
              ))}
            </div>
          )}
          {showMoreActions && !searching && (
            <div
              ref={toolsPanel}
              id="discover-secondary-actions"
              className="discover-secondary-actions"
              hidden={!moreActionsVisible}
            >
              {compactToolbar && !applicationView && !removedView && (
                <Action
                  className="discover-mobile-refresh"
                  previewAllowed
                  disabled={loading}
                  run={async () => refreshMatches()}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Refresh matches
                </Action>
              )}
              {moreActionsVisible && view === "jobs" && localJourney && (
                <ResearchInstructions />
              )}
              {agentTools && (
                <>
                  {moreActionsVisible && (
                    <ApplicationInstructions
                      pendingIds={[...pending.keys()]}
                      jobs={latestJobs}
                      onOpen={(id) => setSelectedId(id, false, !inspectorOpen)}
                    />
                  )}
                  <AgentQueueProgress
                    key={workspacePath}
                    jobs={latestJobs}
                    onNavigate={(id) =>
                      setSelectedId(id, false, !inspectorOpen)
                    }
                  />
                </>
              )}
            </div>
          )}
        </div>
        {applicationView && !searching && (
          <div className="opportunities-application-filters">
            <div
              className="opportunities-stages"
              role="group"
              aria-label="Application stage"
            >
              {applicationStages.map(([value, label]) => (
                <button
                  key={value}
                  ref={value === "submitted" ? submittedStage : undefined}
                  type="button"
                  aria-pressed={section === value}
                  onClick={() =>
                    updateFilters({
                      section: value,
                      status: "",
                    })
                  }
                >
                  {label}{" "}
                  <span>
                    {value === "removed"
                      ? removedRows.length
                      : applicationJobs[value].size}
                  </span>
                </button>
              ))}
            </div>
            {!compactToolbar && earlierQueuesFilter}
          </div>
        )}
        {filters.has("application") && !requestedApplication && (
          <div className="discover-request-error" role="status">
            <p>
              This application is no longer available. Choose another saved
              application.
            </p>
            <button
              type="button"
              onClick={() => updateFilters({ view: "applications" })}
            >
              View applications
            </button>
          </div>
        )}
        <div className="discover-summary">
          <span className="discover-result-count" role="status">
            {loading
              ? "Loading matches…"
              : error && !rows.length && !searching
                ? "Matches unavailable"
                : `${removedView && !searching ? "Removed · " : ""}${visible.length} ${visible.length === 1 ? "role" : "roles"} · ${groups.length} ${groups.length === 1 ? "company" : "companies"}`}
          </span>
          {!searching && employerScope && (
            <button
              ref={employerFilter}
              type="button"
              className="discover-employer-filter"
              aria-label={`Clear company filter: ${scopedEmployerName}`}
              onClick={() => {
                if (updateFilters({ employer: "" })) focusSearchControl();
              }}
            >
              {scopedEmployerName} <X size={14} aria-hidden="true" />
            </button>
          )}
          {!searching && hasActiveFilters && visible.length > 0 && (
            <button
              type="button"
              className="discover-removed-filter"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
          {!searching && (!applicationView || removedView) && (
            <button
              type="button"
              className="discover-removed-filter"
              aria-pressed={removedView}
              onClick={() =>
                updateFilters(
                  removedView
                    ? { view: "jobs" }
                    : { view: "applications", section: "removed" },
                )
              }
            >
              {removedView
                ? "Show available roles"
                : `Removed (${removedRows.length})`}
            </button>
          )}
        </div>
        {removalNotice}
        {(!inspectorOpen || !mobile) && removalRecovery}
        {!inspectorOpen && removal.editor && (
          <div className="discover-removal-inline">{removalEditor}</div>
        )}
        {error && (
          <div className="discover-request-error" role="alert">
            <p>{error}</p>
            <button
              type="button"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                try {
                  await refresh();
                  setAttempt((value) => value + 1);
                } catch {
                  // The provider exposes the failed state refresh; keep this assessment available to retry.
                } finally {
                  setRetrying(false);
                }
              }}
            >
              {retrying ? "Retrying…" : "Retry assessment"}
            </button>
          </div>
        )}
        {saveError && (
          <div
            ref={saveErrorNotice}
            className="discover-request-error"
            role="alert"
            tabIndex={-1}
          >
            <p>{saveError}</p>
            <p>
              Your previous To apply choice is shown. Retry the action or
              refresh.
            </p>
          </div>
        )}
        {loading && !rows.length && !inspectorOpen && (
          <div className="discover-skeleton-board" aria-hidden="true">
            {[0, 1, 2].map((group) => (
              <div className="discover-skeleton-group" key={group}>
                <span className="discover-skeleton-line discover-skeleton-heading" />
                {[0, 1].map((card) => (
                  <div className="discover-skeleton-card" key={card}>
                    <span className="discover-skeleton-line discover-skeleton-badge" />
                    <span className="discover-skeleton-line discover-skeleton-title" />
                    <span className="discover-skeleton-line" />
                    <span className="discover-skeleton-line discover-skeleton-short" />
                    <span className="discover-skeleton-line discover-skeleton-short" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {!loading && !visible.length && !inspectorOpen && (
          <div className="discover-empty">
            <Search size={27} aria-hidden="true" />
            <h2>
              {searching ? "No matching roles" : hasActiveFilters && scopedRows.length
                ? applicationView
                  ? "No applications match these filters"
                  : "No roles match these filters"
                : removedView
                  ? "No removed roles here"
                  : toApplyView
                    ? employerScope
                      ? "No To apply roles at this company"
                      : "No roles to apply for yet"
                    : applicationView
                      ? `No ${section} applications`
                      : pausedResults
                        ? "Companies are paused"
                        : !state.jobs.length
                          ? "Add your first opportunity"
                          : "No roles in Jobs"}
            </h2>
            <p>
              {searching
                ? searchScope === "all"
                  ? "Try another title, company, location or skill."
                  : "Choose All sources or try another search."
                : hasActiveFilters && scopedRows.length
                ? "Clear the search and filters to see everything in this view."
                : removedView
                  ? "Restore roles here to recover their application documents and activity."
                  : toApplyView
                    ? employerScope
                      ? "Clear the company filter to see all To apply roles."
                      : "Choose Apply later on a role to find it here."
                    : applicationView
                      ? "Prepare a draft from a role to start an application."
                      : pausedResults
                        ? "Roles in To apply and application history are available during the cooldown."
                        : !state.jobs.length
                          ? "Import a job URL, paste an advert or refresh a configured source in Search preferences."
                          : "Import more roles or review the ones you plan to apply for."}
            </p>
            {searching ? null : hasActiveFilters && scopedRows.length ? (
              <button
                type="button"
                className="discover-primary"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            ) : applicationView || toApplyView ? (
              <button
                type="button"
                className="discover-primary"
                onClick={() => updateFilters({ view: "jobs" })}
              >
                View Jobs
              </button>
            ) : pausedResults ? (
              <button
                type="button"
                onClick={() => updateFilters({ view: "to-apply" })}
              >
                View To apply
              </button>
            ) : (
              <Link
                className="button discover-primary"
                href="/search/#add-opportunity"
              >
                Add opportunities
              </Link>
            )}
          </div>
        )}
        {(showBoard || inspectorOpen) && (
          <div
            className={`discover-layout${desktopInspector ? " has-inspector" : ""}`}
          >
            <div
              ref={board}
              className="discover-board"
              role="region"
              aria-label="Opportunities by company"
              tabIndex={selected && !mobile ? 0 : undefined}
            >
              {groups.map(({ id, name, roles: opportunities, picks, stackEmployer }) => (
                <section
                  className="discover-column"
                  key={id}
                  data-company-id={id}
                  aria-label={`${name} opportunities`}
                >
                  <header>
                    <h2>
                      <CompanyMark
                        name={name}
                        logoUrl={opportunities.map(({ job }) => employerLogo(job)).find(Boolean)}
                      />
                      <span className="discover-company-name">{name}</span>
                    </h2>
                    <span>{opportunities.length}</span>
                  </header>
                  {reviewStatuses.has(id) && (
                    <p className="discover-match-heading">
                      {reviewStatuses.get(id) === "stale"
                        ? "Company highlights need a new review"
                        : "Company highlights need review"}
                    </p>
                  )}
                  {stackEmployer && (
                    <div className="discover-stack-heading">
                      <span>2 of 2 selected</span>
                      <Link
                        href={employerQueueHref(stackEmployer)}
                        onNavigate={(event) => {
                          if (!canLeave()) event.preventDefault();
                        }}
                      >
                        Change selections
                      </Link>
                    </div>
                  )}
                  {opportunities.map((row, index) => {
                    const { job, match } = row;
                    const resultSources = searchResults?.matches.get(job.id)?.sources;
                    const recommendation = picks.get(job.id);
                    const compact = Boolean(stackEmployer && stacksAtPendingLimit(job));
                    const nextJob = opportunities[index + 1]?.job;
                    const endsStack = compact && (!nextJob || !stacksAtPendingLimit(nextJob) ||
                      Boolean(recommendation && !picks.has(nextJob.id)));
                    const previousJob = opportunities[index - 1]?.job;
                    const layered = endsStack && previousJob && stacksAtPendingLimit(previousJob) &&
                      !(!recommendation && picks.has(previousJob.id));
                    const pendingBlocker = !job.saved
                      ? job.pending_blocker ??
                        (failedAdmission?.jobId === job.id ? failedAdmission.blocker : undefined)
                      : undefined;
                    const capacityBlocker = !currentRemoval(job) && !hasRecordedSubmission(applications.get(job.id), job)
                      ? displayedBlocker(job, pendingBlocker)
                      : undefined;
                    const blockerText = capacityBlocker &&
                      companyBlockerMessage(capacityBlocker, job, state._workspace.timezone);
                    const showPendingAction = pendingRole(job);
                    const pendingCapacity = view === "jobs" && showPendingAction
                      ? pendingCapacityStatus(job, pendingBlocker)
                      : undefined;
                    const blockerId = blockerText ? `capacity-${job.id}` : undefined;
                    const roleBadge = roleStatus(
                      job,
                      applications.get(job.id),
                      client.preview,
                    );
                    const status = resultSources && (
                      roleBadge?.label === "To apply" ||
                      (roleBadge?.label === "New" && resultSources.includes("removed"))
                    ) ? undefined : roleBadge;
                    const salary = advertisedSalary(job, {
                      compact: true,
                      missing: "",
                    });
                    const location = job.location || job.city;
                    const metadata = [location, job.work_arrangement]
                      .filter(Boolean)
                      .join(" · ");
                    const evidence = !applicationView && !compact
                      ? requirementEvidence(match.evidence, state.facts, job)
                      : [];
                    const gaps = remainingEvidenceGaps(
                      match.gaps,
                      evidence,
                    ).length;
                    const caution =
                      match.hard_conflicts[0] ||
                      match.unknowns.find(
                        (warning) => warning !== "Work rights / sponsorship need confirmation",
                      ) ||
                      (gaps
                        ? `${gaps} evidence ${gaps === 1 ? "gap" : "gaps"}`
                        : "");
                    const related = evidence.filter(
                      ({ facts, careerFacts, confirmedForJob }) =>
                        facts.length || careerFacts.length || confirmedForJob,
                    ).length;
                    const card = (
                      <article
                        className={[
                          "discover-card",
                          compact && "discover-compact-role",
                          endsStack && "discover-compact-end",
                          layered && "discover-compact-layers",
                          selectedId === job.id && "is-selected",
                        ].filter(Boolean).join(" ")}
                        data-job-id={job.id}
                      >
                        <div className="discover-card-top">
                          <div className="discover-card-summary">
                            <button
                              ref={(element) => {
                                if (element) {
                                  cardButtons.current.set(job.id, element);
                                  if (selectedId === job.id)
                                    opener.current = element;
                                } else {
                                  cardButtons.current.delete(job.id);
                                }
                              }}
                              type="button"
                              className="discover-card-open"
                              aria-label={`Assess ${job.title} at ${job.employer}`}
                              aria-pressed={selectedId === job.id}
                              onClick={(event) => {
                                if (setSelectedId(job.id, false, !inspectorOpen)) {
                                  opener.current = event.currentTarget;
                                  setMotionRevision((value) => value + 1);
                                }
                              }}
                            >
                              <h3>{job.title}</h3>
                              {compact && (
                                <>
                                  {metadata && <span className="discover-card-location">{metadata}</span>}
                                  <ChevronRight size={16} aria-hidden="true" />
                                </>
                              )}
                            </button>
                            {!compact && (metadata || status || pendingCapacity) && (
                              <div className="discover-card-metadata">
                                {metadata && (
                                  <span className="discover-card-location">{metadata}</span>
                                )}
                                {status && (
                                  <span className={`discover-status ${status.tone}`}>
                                    {status.label}
                                  </span>
                                )}
                                {pendingCapacity && (
                                  <span className="discover-capacity-status">
                                    {pendingCapacity}<span className="visually-hidden"> for this company</span>
                                  </span>
                                )}
                              </div>
                            )}
                            {resultSources && (
                              <div className="discover-card-sources">
                                {opportunitySearchSources.map(([source, label]) =>
                                  source !== "all" && resultSources.includes(source) ? (
                                    <span key={source} className={`discover-source-badge ${source}`}>
                                      {label}
                                    </span>
                                  ) : null,
                                )}
                                {earlierQueueRoles.has(job.id) && (
                                  <span className="discover-source-badge">Earlier queue</span>
                                )}
                              </div>
                            )}
                          </div>
                          {!compact && (
                            <div className="discover-card-tools">
                              {currentRemoval(job) ? (
                                <>
                                  <button
                                    type="button"
                                    className="discover-icon-button"
                                    aria-label={`Add removal reason for ${job.title}`}
                                    title="Add removal reason"
                                    onClick={() =>
                                      addRemovalReason(job, currentRemoval(job)!)
                                    }
                                  >
                                    <MessageSquare size={16} />
                                  </button>
                                  <Action
                                    previewAllowed
                                    keepContentWhileBusy
                                    className="discover-icon-button"
                                    aria-label={`Restore ${job.title}`}
                                    title="Restore role"
                                    run={async () => restoreJob(job)}
                                  >
                                    <RotateCcw size={16} />
                                  </Action>
                                </>
                              ) : (
                                <Action
                                  previewAllowed
                                  keepContentWhileBusy
                                  className="discover-icon-button"
                                  aria-label={`Remove ${job.title}`}
                                  title="Remove role"
                                  run={async () => removeJob(job)}
                                >
                                  <CircleMinus size={16} />
                                </Action>
                              )}
                              {showPendingAction && !pendingCapacity && (
                                <Action
                                  previewAllowed
                                  keepContentWhileBusy
                                  data-opportunity-id={job.id}
                                  className={`discover-icon-button ${job.saved ? "is-saved" : ""}`}
                                  disabled={savedOverrides[job.id]?.pending ||
                                    Boolean(pendingBlocker && !canResolveCompanyBlocker(pendingBlocker))}
                                  aria-describedby={blockerId}
                                  aria-label={`${pendingActionLabel(job.saved)} · ${job.title}`}
                                  title={pendingActionLabel(job.saved)}
                                  aria-pressed={Boolean(job.saved)}
                                  run={async (button) =>
                                    saveJob(job.id, !job.saved, button)
                                  }
                                >
                                  <Bookmark
                                    size={16}
                                    fill={job.saved ? "currentColor" : "none"}
                                  />
                                </Action>
                              )}
                            </div>
                          )}
                        </div>
                        {recommendation && (
                          <p className="discover-match-reason">
                            <Star size={13} aria-hidden="true" />
                            <span>{recommendation}</span>
                          </p>
                        )}
                        {!compact && (
                          <>
                            {client.preview && (
                              <OpportunityListingLink
                                url={job.url}
                                className="discover-card-listing"
                                label={`View listing for ${job.title} at ${job.employer}`}
                              >
                                View listing
                              </OpportunityListingLink>
                            )}
                            {salary && (
                              <p
                                className="discover-card-salary"
                                title={advertisedSalary(job)}
                              >
                                {salary}
                              </p>
                            )}
                            {!applicationView && (related > 0 || caution) && (
                              <div className="discover-card-fit">
                                {related > 0 && (
                                  <p>
                                    Related evidence for {related}{" "}
                                    {related === 1 ? "requirement" : "requirements"}
                                  </p>
                                )}
                                {caution && (
                                  <p className="discover-card-check">
                                    <ShieldAlert size={14} aria-hidden="true" />
                                    <span>{caution}</span>
                                  </p>
                                )}
                              </div>
                            )}
                            {blockerText && !pendingCapacity && (
                              <p className="discover-capacity-note" id={blockerId}>
                                {blockerText}
                              </p>
                            )}
                            {(removedView || searching) && currentRemoval(job)?.reason && (
                              <p
                                className="discover-removal-reason"
                                title={currentRemoval(job)?.reason}
                              >
                                Reason: {currentRemoval(job)?.reason}
                              </p>
                            )}
                          </>
                        )}
                      </article>
                    );
                    return (
                      <Fragment key={job.id}>
                        {recommendation && (!previousJob || !picks.has(previousJob.id)) && (
                          <h3 className="discover-match-heading">Best matches for you</h3>
                        )}
                        {!recommendation && previousJob && picks.has(previousJob.id) && (
                          <h3 className="discover-match-heading discover-more-roles">More roles</h3>
                        )}
                        {card}
                      </Fragment>
                    );
                  })}
                </section>
              ))}
            </div>
          </div>
        )}
        {agentTools && filteredRows.length > pendingPageSize && (
          <div
            className="actions agent-queue-pagination"
            role="group"
            aria-label="To apply pages"
          >
            <button
              type="button"
              className="secondary"
              disabled={!pendingOffset}
              onClick={() =>
                updateFilters({
                  offset: String(pendingOffset - pendingPageSize),
                })
              }
            >
              Previous page
            </button>
            <span>
              {pendingOffset + 1}–{pendingOffset + visible.length} of{" "}
              {filteredRows.length}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={pendingOffset + visible.length >= filteredRows.length}
              onClick={() =>
                updateFilters({
                  offset: String(pendingOffset + pendingPageSize),
                })
              }
            >
              Next page
            </button>
          </div>
        )}
        {!searching && applicationView &&
          section === "submitted" &&
          Boolean(state.historical_decisions?.length) && (
            <section className="opportunities-historical">
              <h2>Earlier submission records</h2>
              <p>
                These records do not confirm which document bytes were
                submitted.
              </p>
              {state.historical_decisions?.map((record, index) => (
                <p key={index}>
                  {record.employer} · {record.status}
                </p>
              ))}
            </section>
          )}
      </div>
      {selected && (
        <OpportunityInspector
          animateInteractions={animateInteractions}
          motionRevision={motionRevision}
          row={selected}
          application={selectedApplication}
          panel={panel}
          onOpenPanel={openPanel}
          agentProgress={
            localJourney &&
            hasListingRecord &&
            !state._workspace.demo && (
              <RoleAgentWork
                key={selected.job.id}
                job={selected.job}
                applicationId={selectedApplication?.id}
                canStart={
                  !submitted &&
                  !selected.job.company?.submitted_vacancy &&
                  !selected.job.application_blocker &&
                  !currentRemoval(selected.job) &&
                  Boolean(profileId)
                }
              />
            )
          }
          submissionRecord={
            submitted &&
            panel !== "files" && (
              <SubmissionRecord
                key={selected.job.id}
                job={selected.job}
                application={selectedApplication}
                active
                recent={submission}
              />
            )
          }
          applicationContent={
            selectedApplication && (
              <>
                {(panel === "activity" || panel === "files") && (
                  <ApplicationVersions
                    application={selectedApplication}
                    onSelect={(app) => openVersion(app, panel)}
                  />
                )}
                <OpportunityApplication
                  application={selectedApplication}
                  job={selected.job}
                  tab={panel}
                  nextAction={
                    localJourney &&
                    hasListingRecord &&
                    !state._workspace.demo &&
                    selectedDraft ? (
                      <CompanySubmission
                        key={selectedApplication.id}
                        app={selectedApplication}
                        job={selected.job}
                        visible={panel === "documents"}
                        canStart={
                          !submitted &&
                          !selected.job.company?.submitted_vacancy &&
                          (!selected.job.application_blocker ||
                            selected.job.application_blocker.code === "application_in_progress") &&
                          !currentRemoval(selected.job)
                        }
                        onIntegrityIssue={() => openPanel("files")}
                        onRecord={recordSubmission}
                      />
                    ) : undefined
                  }
                />
              </>
            )
          }
          facts={state.facts}
          timezone={state._workspace.timezone}
          mobile={mobile}
          position={Math.max(0, selectedIndex)}
          count={selectedIndex < 0 ? 1 : navigationRows.length}
          rankingCurrent={currentRanking.key === requestKey && !error && assessmentAvailable}
          assessmentAvailable={assessmentAvailable}
          hasListingRecord={hasListingRecord}
          canChangePending={pendingRole(selected.job)}
          pendingRestricted={Boolean(selectedPendingBlocker && !canResolveCompanyBlocker(selectedPendingBlocker))}
          pendingCapacity={view === "jobs" ? pendingCapacityStatus(selected.job, selectedPendingBlocker) : undefined}
          applicationRestriction={
            selectedRestriction &&
            !submitted &&
            !currentRemoval(selected.job) && (
              <ApplicationException
                key={`${selected.job.id}:${selectedRestriction.code}`}
                job={selected.job}
                blocker={selectedRestriction}
                mode="pending"
                onResolved={async () => {
                  const visit = roleVisit.current;
                  await refresh();
                  if (
                    retryAdmissionId === selected.job.id &&
                    selectedPendingBlocker &&
                    visit === roleVisit.current
                  ) {
                    await saveJob(selected.job.id, true, undefined, true);
                  } else {
                    notify?.("Employer information saved.");
                  }
                }}
              />
            )
          }
          onAddEvidence={
            hasListingRecord && !client.preview
              ? async (requirement, details) => {
                  await run(
                    "requirement-evidence",
                    {
                      job_id: selected.job.id,
                      requirement,
                      ...(details ? { details } : { save_skill: true }),
                    },
                    details
                      ? "Career evidence saved."
                      : "Skill saved to career evidence.",
                  );
                }
              : undefined
          }
          saving={Boolean(savedOverrides[selected.job.id]?.pending)}
          saveError={saveError}
          preview={client.preview}
          onClose={closeInspector}
          onPrevious={() => moveSelection(selectedIndex - 1)}
          onNext={() => moveSelection(selectedIndex + 1)}
          onSave={async (button) =>
            saveJob(selected.job.id, !selected.job.saved, button)
          }
          onPrepare={prepareApplication}
          onRemove={() => removeJob(selected.job)}
          onRestore={() => restoreJob(selected.job)}
          removalFeedback={mobile ? removalRecovery : undefined}
          removalEditor={removalEditor}
          reasonEditorId={removal.editor?.removalId}
        />
      )}
    </div>
  );
}
