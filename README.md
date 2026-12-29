# Flight Director

**Your idea. Your AI development team. Your software.**

Flight Director is a local-first, model-agnostic AI development workspace designed to take a software project from an idea through research, planning, implementation, independent review and delivery. Its goal is to make that process accessible to new creators while giving experienced developers control over their tools, models and project data.

Instead of managing a collection of AI chats yourself, describe the outcome you want, let a team of specialized agents coordinate the work, and follow their progress through Flight Paths. Review the evidence and decide what is ready to share.

> **Community source preview · Apache 2.0**  
> Based on 1.0.39 with a proposed fix for accidental Resume after Restore. This is an evaluation build for a fresh workspace, not a supported desktop release. Public installers and automatic updates are not available yet.

## What makes Flight Director different

- **One coordinated team:** Assign work to specialized AI roles and track the stages of a project, from a brief to implementation and review.
- **Model choice:** Use compatible cloud or local model providers rather than tying your project to one model; connected work requires an eligible provider and available capacity.
- **Cortex learning:** An evolving approach to retaining relevant lessons from previous work, evaluating those lessons and applying them to later tasks under human-controlled boundaries.
- **Independent review and security:** Separate development from verification so a proposed change is not automatically treated as ready to deploy.
- **Local-first ownership:** Projects and workspace records belong on your computer. Cloud providers and connected services may receive the context required for their work.

## The development lifecycle

| Stage | Purpose |
| --- | --- |
| Discover | Shape an idea and investigate requirements. |
| Plan | Define tasks, outcomes and acceptance checks. |
| Build | Implement in a project workspace. |
| Verify | Review changes, test behavior and identify security concerns. |
| Deliver | Prepare and review a proposed release. |
| Maintain | The longer-term goal is monitored maintenance and evidence-based improvement. |

The public preview is intentionally limited. It includes the coordinator, project rooms, tests and synthetic examples. Desktop packaging, public update delivery and live deployment are not part of this preview. See the scope below before evaluating it.

## Try a first project

1. Install Node.js 24. Use a separate local account or a disposable development environment with no saved logins. Close any other instance using port 4317.
2. Open a terminal in the folder containing this README. Run `cd FlightDirector`. For a first look without starting AI work, run `FD_TEST_OFFLINE=1 node server.mjs` on macOS or Linux. In PowerShell, run `$env:FD_TEST_OFFLINE="1"` followed by `node server.mjs`. Keep the window open. This test mode is not a network sandbox.
3. Open [Flight Director on this computer](http://127.0.0.1:4317). Choose **Projects → New project**. Try “Make a reading list. Let me check off books and show me how many are left.”
4. Choose **Create project** to save the idea. Or choose **Open folder**, leave the original read-only, select the files to include and review the summary before importing.
5. For the tour, stop here. For connected work, close the test server, open a new terminal in the FlightDirector folder and run `node server.mjs`. Before starting the team, review the provider and usage settings. Work requires an available model. Connected services can receive project context and use subscription allowance. Use sample data and only tools you trust.
6. Use **Work on project** to request changes. Follow progress in **Flight Paths**. Inspect the files and checks before sharing anything.

**Use only code you trust.** Building or testing projects can run programs on your computer. Connected mode may discover existing provider sessions. Signing in to GitHub can give its command-line tool broader permissions than this preview uses. Avoid private accounts, production targets and account changes during evaluation.

The browser talks to a local process. Keep it on this computer. Default workspace data lives under `FlightDirector/data`. Never commit that folder. Stop the server with Ctrl+C. Keep your production projects and credentials separate.

## Help improve Flight Director

Flight Director is intended to become a community-built development platform. Its long-term contribution loop is simple: contributors use the project to investigate ideas or fix problems, submit evidence-backed changes, and maintainers independently review the results before accepting an update.

We welcome thoughtful feedback, reproducible issues and suggestions. Please read [CONTRIBUTING.md](CONTRIBUTING.md) for the current contribution process and keep examples synthetic. Never submit credentials, private workspaces or customer information.


## Scope

The source preview includes the coordinator, project room, tests and synthetic examples. The built-in GitHub adapter refuses API writes. The browser startup path blocks private maintainer operations. Some screens describe desktop-only workflows. The sample owner, game and server profiles are test data. Do not use them for publishing. The examples do not authorize a live deployment. There is no public binary, automatic update service, production signing key or configured release destination. Check published source revisions manually and keep backups. Do not install this snapshot over a desktop workspace. Provider subscriptions, GitHub access and deployment permission are separate.

See [contributing](CONTRIBUTING.md), [workspace notes](FlightDirector/README.md) and [third-party notices](NOTICE). Original Flight Director code is offered under [Apache License 2.0](LICENSE). Bundled third-party works keep their own licenses.
