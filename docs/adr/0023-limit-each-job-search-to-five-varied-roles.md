---
status: accepted
---
# Limit each job search to five varied roles

On 10 December 2026 the owner chose to see at most five jobs from each search, picked for fit and spread across different but related kinds of role. This replaces the earlier presentation rule of up to ten roles per company, and workspace rules can no longer ask for every eligible role.

The limit covers the whole search. Agents still check every role at the companies they cover, so the five come from a full comparison and the rest stay in Jobs. An agent judges fit and names each role type. `company-research-complete` requires that shortlist and refuses more than five roles, more than two of one role type, repeated vacancies and unavailable roles. Keeping the check in the shared operation applies it to any agent, through the local API or the CLI.

Find new jobs uses the profile's preferences for fit and compares job titles without seniority, team or location to spot repeats. It selects one job of each type first. A second job of a type can fill a remaining place, up to the same two-per-type limit. The bundled guide, copied prompt and Codex gate also state the limit for agents working outside the completion operation.
