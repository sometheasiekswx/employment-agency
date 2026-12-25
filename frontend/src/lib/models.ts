/** API data owned and validated by the Python services. No storage logic lives here. */
export interface Identity {
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  languages?: string;
}
export interface Fact {
  id: string;
  text: string;
  category?: string;
  association?: string;
  dates?: string;
  claim_key?: string;
  confirmed: boolean;
  retired?: boolean;
  conflict?: boolean;
  source?: { name?: string; at?: string };
}
export interface Profile {
  id: string;
  name: string;
  roles: string[];
  locations: string[];
  seniority: string[];
  arrangements: string[];
  hard: string[];
  exclude: string[];
  work_rights: string[];
  needs_sponsorship: boolean;
  minimum: number;
  currency: string;
  period: string;
  template: string;
  include_stretch: boolean;
  include_unknown: boolean;
}
export interface Salary {
  conversion?: { currency: string; rate: number; as_of: string; source: string };
  estimate?: {
    sources: string[];
    as_of: string;
    reason: string;
    confidence: "low" | "medium" | "high";
  };
  min?: number;
  max?: number;
  currency?: string;
  period?: string;
  basis?: string;
}
export interface JobRemoval {
  id: string;
  at: string;
  reason: string;
  reason_updated_at?: string;
  restored_at?: string;
  superseded_by_submission?: boolean;
  legacy_application_id?: string;
}
export interface JobRemovalResult {
  id: string;
  removals: JobRemoval[];
}
interface SubmissionTime {
  at: string;
  assumed: boolean;
}

export interface Job {
  hiring_employer_verified?: boolean;
  published_alias_proof?: string;
  application_blocker?: ApplicationBlocker;
  pending_blocker?: ApplicationBlocker;
  company?: {
    id: string;
    name?: string;
    remaining: number;
    pending_only_count?: number;
    vacancy_id?: string | null;
    overflow?: boolean;
    review_needed?: boolean;
    logo_url?: string;
    cooling: boolean;
    submitted_vacancy?: boolean;
    cooldown_until?: string;
    cooldown_time_assumed?: boolean;
  };
  submission_time?: SubmissionTime | null;
  id: string;
  saved?: boolean;
  demo_new?: false;
  demo_active?: true;
  removals?: JobRemoval[];
  title: string;
  employer: string;
  location?: string;
  city?: string;
  url?: string;
  careers_url?: string;
  source?: string;
  email?: string;
  description?: string;
  description_sha256?: string;
  requirements?: string[];
  requirement_evidence?: Record<
    string,
    { confirmed?: boolean; fact_ids?: string[] }
  >;
  matched_skill_evidence?: Record<string, string[]>;
  closes?: string;
  posted_at?: string;
  reposted_at?: string;
  checked_at?: string;
  seniority?: string;
  work_arrangement?: string;
  eligibility?: string;
  sponsorship?: string;
  prior_application?: string;
  availability?: string;
  salary?: Salary | string;
  expectation?: {
    target?: string;
    basis?: string;
    source?: string;
    confidence?: string;
  };
}
export interface ReviewComment {
  at: string;
  kind?: string;
  status?: string;
  text: string;
}
export interface Application {
  document_correction?: { at: string; reason: string };
  id: string;
  job_id: string;
  title: string;
  employer: string;
  status: "draft" | "reviewed" | "submitted" | "rejected";
  demo_draft?: boolean;
  created_at?: string;
  reviewed_at?: string;
  submitted_at?: string;
  submission_time?: SubmissionTime | null;
  folder?: string;
  manifest_hash?: string;
  submission_record?: {
    at: string;
    previous_status: string;
    prior_application?: string;
    token: string;
    prior_token?: string;
  };
  submission_correction?: {
    at: string;
    reason: string;
    recovery_application_id: string;
  };
  submission_recovery?: {
    original_id: string;
    at: string;
    reason: string;
    recorded_at?: string;
  };
  submission_correction_blocked?: string;
  archived?: boolean;
  fit_summary?: string;
  warnings?: string[];
  documents?: Record<string, string>;
  file_changes?: string[];
  file_check_required?: boolean;
  migration_warning?: string;
  comments: ReviewComment[];
}
export interface WorkspaceSettings {
  salary_floor?: { minimum: number; currency: string; period: string } | null;
  matching_key?: string;
  agent_queue?: boolean;
  workspace_id?: string;
  snapshot?: {
    status: "current" | "pending" | "conflict";
    revision: number;
    published_revision: number;
  };
  company_cooldown_months?: number;
  demo?: boolean;
  path: string;
  label: string;
  master: string;
  master_template: boolean;
  timezone: string;
  preferred_locations: string[];
  setup_complete: boolean;
}
export interface MasterState {
  exists: boolean;
  changed: boolean;
  path: string;
  sha256?: string;
}
export interface MasterProposal {
  sha256: string;
  diff: string;
  conflicts: unknown[];
  identity: Identity;
  candidates: Fact[];
}
export interface Run {
  id: string;
  profile: Profile;
  status: string;
  packages: string[];
  count: number;
  note?: string;
  reserved: number;
  errors: unknown[];
}
export interface Match {
  eligible_for_preparation: boolean;
  has_matching_facts?: boolean;
  stretch?: boolean;
  hard_conflicts: string[];
  unknowns: string[];
  gaps: string[];
  evidence: unknown;
  preferences: unknown;
  salary_notes?: string[];
  salary_expectation: unknown;
}
export interface RankedJob {
  job: Job;
  match: Match;
}
export interface ApplicationQueueEntry {
  job_id: string;
  application_id: string | null;
  stage: "active" | "submitted" | "removed" | "saved";
  archived: boolean;
}
export interface AgentIntent {
  id: string;
  marked: boolean;
  updated_at: string;
}

export type AgentChannel = "website" | "telegram" | "email";
export interface AgentCapabilities {
  available: boolean;
  reason: string;
  channels: Record<AgentChannel, { available: boolean; reason: string }>;
  roles?: { job_id: string; available: boolean; reason: string }[];
}

export interface AgentRun {
  id: string;
  job_id: string;
  application_id?: string;
  document_application_id?: string | null;
  status:
    | "queued"
    | "preparing"
    | "applying"
    | "needs_help"
    | "interrupted"
    | "stopping"
    | "stopped"
    | "uncertain"
    | "record_pending"
    | "submitted";
  message: string;
  channel?: AgentChannel;
  question?: { id: string; prompt: string; field?: string };
  can_resume: boolean;
  can_resolve?: boolean;
  can_associate_document?: boolean;
  can_stop: boolean;
  receipt?: Record<string, unknown>;
  occurred_at?: string;
  updated_at: string;
}

export interface SubmissionAttempt {
  document_correction?: Application["document_correction"];
  id: string;
  application_id: string;
  document_application_id?: string | null;
  self_apply_request?: string;
  channel: string;
  status: string;
  note?: string;
  can_retry_cancel?: boolean;
  binding: { job_id: string; destination?: string };
  continue_url?: string;
  payload?: { to?: string; url?: string };
  submission_channel?: AgentChannel | "other";
  submission_destination?: string;
  documents_used?: boolean | null;
  follow_up?: string;
  occurred_at?: string;
  created_at?: string;
  updated_at?: string;
  receipt?: Record<string, unknown>;
}

export interface ApplicationBlocker {
  code: string;
  message: string;
}

export interface ApplicationHandoff {
  workspace: string;
  workspace_id: string;
  job_ids: string[];
  text: string | null;
  blockers: (ApplicationBlocker & { job_id: string | null })[];
}

export interface ResearchHandoff {
  workspace: string;
  workspace_id: string;
  profile_id: string | null;
  text: string;
}

export interface RoleApplicationContext {
  job: Job;
  application: Application | null;
  employer: { id: string; name: string } | null;
  employer_link?: { vacancy_id: string } | null;
  allowance: {
    remaining: number;
    occupied?: string[];
    overflow?: boolean;
    pending_job_ids?: string[];
  };
  listing_sha256: string;
  destinations: {
    channel: AgentChannel;
    value: string;
    source_url: string;
    required?: boolean;
    instructions?: string;
  }[];
  blockers: ApplicationBlocker[];
}

export interface CompanyBestMatches {
  employer_id: string;
  profile_id: string;
  picks: { job_id: string; reason: string }[];
}

export interface CompanyHighlightReview {
  employer_id: string;
  profile_id: string;
  vacancy_count: number;
  status: "missing" | "stale";
}

export interface WorkspaceState {
  application_queue?: ApplicationQueueEntry[];
  company_best_matches?: CompanyBestMatches[];
  company_highlight_reviews?: CompanyHighlightReview[];
  agent_intents?: AgentIntent[];
  identity: Identity;
  facts: Fact[];
  profiles: Profile[];
  jobs: Job[];
  unlisted_removals?: Record<string, JobRemoval[]>;
  sources: {
    id: string;
    kind: string;
    board: string;
    status: string;
    checked_at?: string;
    error?: string;
  }[];
  runs: Run[];
  applications: Application[];
  consents: Record<string, unknown>;
  historical_decisions?: { employer: string; status: string }[];
  _workspace: WorkspaceSettings;
  _master: MasterState;
  _hosted?: boolean;
}
export interface StateResponse {
  state: WorkspaceState;
  token: string;
  version?: string;
}
export type Block = [string, string];
export interface EditorDocument {
  id: string;
  document: "resume" | "cover-letter";
  base: string;
  mode: "blocks" | "tex" | "view";
  pdf: string;
  source?: string;
  blocks?: Block[];
  notice?: string;
}
export interface HistoryVersion {
  id: string;
  city: string;
  company: string;
  job: string;
  label: string;
  generated_at: string;
  date_uncertain: boolean;
  source: string;
  files: string[];
}
export type RequestData = Record<string, unknown>;
