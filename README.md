# Flight Director | Open-Source AI Development Suite

**Your idea. Your AI development team. Your software.**

Flight Director is an open-source, local-first AI development suite with model-agnostic, multi-agent orchestration, designed to take a software project from an idea through research, planning, implementation, independent review and delivery. Its goal is to make that process accessible to new creators while giving experienced developers control over their tools, models and project data.

Instead of managing a collection of AI chats yourself, describe the outcome you want, let a team of specialized agents coordinate the work, and follow their progress through Flight Paths. Review the evidence and decide what is ready to share.

## Try Flight Director Community 1.0.44

[Download for Windows (x64)](https://github.com/obi-nakamoto/FlightDirector-Community/releases/download/community-v1.0.44/FlightDirector-Community-1.0.44-Windows-x64-Setup.exe) | [Download for Mac (Universal)](https://github.com/obi-nakamoto/FlightDirector-Community/releases/download/community-v1.0.44/FlightDirector-Community-1.0.44-Mac-Universal.dmg) | [SHA-256 checksums](https://github.com/obi-nakamoto/FlightDirector-Community/releases/download/community-v1.0.44/SHA256SUMS.txt)

**Already using Community?** Keep automatic updates on and let active work finish. To get the Windows launcher fix, quit Community from the icon near the clock, then run the new installer once using the same Windows account. You can keep your projects and settings.

**Windows 11** · Open the setup file and choose **Install**. Look for the publisher **Scott Faunce**. Flight Director opens in your browser and runs on your computer. Reopen it from the Start menu.

**macOS 13.5 or later** · Open the disk image, drag **Flight Director Community** into **Applications**, then open the app. The download supports Apple silicon and Intel.

**Start with a sample project.** Choose **Start tour**, then **Projects → New project**. Try “Build a shift handoff board. Show open tasks, who owns each one and what needs attention next.” Choose **Create project**. You can explore and save the brief before connecting an AI service.

Use a fresh workspace and fictional data. To build with agents, connect a compatible provider, check your usage settings and choose **Work on project**. Follow the team in **Flight Paths**. Connected services may receive project details and charge for usage.

This preview checks for signed Community updates. Some changes will require a new installer. If your computer blocks installation, keep its security settings in place and check with your IT team.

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

The public preview is intentionally limited. It includes the coordinator, project rooms, tests and synthetic examples. Use the desktop downloads above for signed updates. Live deployment is outside the scope of this preview. See the scope below before evaluating it.

## Run from source (optional)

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

The source preview includes the coordinator, project room, tests and synthetic examples. The built-in GitHub adapter refuses API writes. The browser startup path blocks private maintainer operations. Some screens describe desktop-only workflows. The sample owner, game and server profiles are test data. Do not use them for publishing. The examples do not authorize a live deployment. The source checkout does not update itself. Check published revisions manually and keep backups. Do not install this snapshot over a desktop workspace. Provider subscriptions, GitHub access and deployment permission are separate.

See [contributing](CONTRIBUTING.md), [workspace notes](FlightDirector/README.md) and [third-party notices](NOTICE). Original Flight Director code is offered under [Apache License 2.0](LICENSE). Bundled third-party works keep their own licenses.
