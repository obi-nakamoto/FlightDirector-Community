# Contributing

Start with one small change and a clear example. For a wording change, explain which screen it affects and how someone can check it. For a bug, include the steps, expected result and actual result using invented data.

Fork the project into your own account when contributions open. Use your own branch. Review every file in the diff. Keep credentials, private project names, chats, memories, local data, logs and signing material out. Use a normal pull request against the public project once submissions are open. A maintainer reviews proposals before any merge. Releases require a separate decision. Do not use the private desktop maintainer tools.

## Check your work

The test flag is not a sandbox. Run tests only in a disposable environment with no personal accounts. Use Node.js 24, Python 3, Git and Chrome for the full set of checks. Some cases require macOS. From the FlightDirector directory on macOS or Linux, run

```sh
FD_TEST_OFFLINE=1 node --test test.mjs takeover.test.mjs github.test.mjs desktop.test.mjs channel.test.mjs
```

Include what passed, what failed and anything you could not run. Use invented credentials and test fixtures only. If you discover a security or privacy issue, keep sensitive details private and contact a maintainer through a verified private channel.
