# Working with Employment Agency

This public repository holds the application. Career data lives in a separate private workspace and never belongs here. Read [CONTRIBUTING.md](CONTRIBUTING.md) before changing code.

## Finding jobs

**Present at most five jobs per search.** This applies to every agent, every follow-up and every way of looking for jobs.

- Five is the total for the search, not a number per company.
- Present only roles that fit the search profile and confirmed career facts. Show fewer when fewer fit.
- Vary them across different but related role types, with at most two of one type.
- A request for more jobs is a new search with its own five.

Research salary for every checked vacancy. Use employer-published pay when available, otherwise save a dated, sourced estimate in the Salary field and show it with `~`. In searches and applications, comparable fixed base pay passes each workspace and profile minimum when the lower bound meets it or the upper bound exceeds it. Report the full range and flag when the minimum is uncertain. Missing salary evidence blocks completion.

Read the workspace's own instructions, then follow the [research workflow](docs/agents.md#research-five-companies). `company-research-complete` checks the shortlist. Keep the limit even when a search does not reach that step.
