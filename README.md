# Flight Director

A local workspace for managing software projects with AI. Describe something you want to build, give the team a brief, and follow each step in Flight Paths. Review the work before deciding where to send it.

**Source preview** based on 1.0.39 with a proposed fix for accidental Resume after Restore. This is an evaluation build for a fresh workspace. There is no public installer or update channel.

## Try a first project

1. Install Node.js 24. Use a separate local account or a disposable development environment with no saved logins. Close any other instance using port 4317.
2. Open a terminal in the folder containing this README. Run `cd FlightDirector`. For a first look without starting AI work, run `FD_TEST_OFFLINE=1 node server.mjs` on macOS or Linux. In PowerShell, run `$env:FD_TEST_OFFLINE="1"` followed by `node server.mjs`. Keep the window open. This test mode is not a network sandbox.
3. Open [Flight Director on this computer](http://127.0.0.1:4317). Choose **Projects → New project**. Try “Make a reading list. Let me check off books and show me how many are left.”
4. Choose **Create project** to save the idea. Or choose **Open folder**, leave the original read-only, select the files to include and review the summary before importing.
5. For the tour, stop here. For connected work, close the test server, open a new terminal in the FlightDirector folder and run `node server.mjs`. Before starting the team, review the provider and usage settings. Work requires an available model. Connected services can receive project context and use subscription allowance. Use sample data and only tools you trust.
6. Use **Work on project** to request changes. Follow progress in **Flight Paths**. Inspect the files and checks before sharing anything.

**Use only code you trust.** Building or testing projects can run programs on your computer. Connected mode may discover existing provider sessions. Signing in to GitHub can give its command-line tool broader permissions than this preview uses. Avoid private accounts, production targets and account changes during evaluation.

The browser talks to a local process. Keep it on this computer. Default workspace data lives under `FlightDirector/data`. Never commit that folder. Stop the server with Ctrl+C. Keep your production projects and credentials separate.

## Scope

The source preview includes the coordinator, project room, tests and synthetic examples. The built-in GitHub adapter refuses API writes. The browser startup path blocks private maintainer operations. Some screens describe desktop-only workflows. The sample owner, game and server profiles are test data. Do not use them for publishing. The examples do not authorize a live deployment. There is no public binary, automatic update service, production signing key or configured release destination. Check published source revisions manually and keep backups. Do not install this snapshot over a desktop workspace. Provider subscriptions, GitHub access and deployment permission are separate.

See [contributing](CONTRIBUTING.md), [workspace notes](FlightDirector/README.md) and [third-party notices](NOTICE). Original Flight Director code is offered under [Apache License 2.0](LICENSE). Bundled third-party works keep their own licenses.
