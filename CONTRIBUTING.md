# Contributing to Teacher Inline

This project is published under the MIT license; see `LICENSE` and `LICENSE-NOTICE.md`. Contributions are welcome under that license.

Keep the protocol and presentation source authoritative; regenerate the browser bundle with `npm run build` and include the resulting artifact. Run `npm run check` and `npm test`. Add a regression case when a change affects question association, duplicate quotations, nested follow-ups, range restoration, rejected submission or interruption.

Avoid storing private prompts, conversations, screenshots, credentials or installed-application paths in source fixtures. Use synthetic examples for public tests. Desktop mode generation should read a caller-supplied archive and source directory, preserving every standard component except the declared persona and skill-root changes.

Host versions and actual tests should be stated precisely. A successful build or model request does not prove instructional correctness or learner understanding. UI changes require a real client check in a disposable local profile before release; keep any personal client evidence outside the public archive.

There is no automatic installation, publication, remote creation, git commit or lifecycle build script in this repository. Release publication is a manual maintainer step after the public-data review.
