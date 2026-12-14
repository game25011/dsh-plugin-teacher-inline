# Teacher Inline

A local DeepSeek Harness plugin that attaches follow-up questions and replies to the relevant passage of a teacher answer. Follow-ups can be nested. The original answer stays intact; the main composer remains available to continue the lesson.

Open source under the MIT license — see `LICENSE` and `LICENSE-NOTICE.md`. The plugin is distributed from this repository and is not published to npm.

## DSH compatibility

The declared host requirement is `engines.dsh: ^0.3.0-rc.1`. Version 0.6.2 restored compatibility with the DSH **0.3.0-rc.1** upgrade; 0.6.3 is a packaging and skill-root repair for the same host range.

- 0.3.0 renamed `@deepseek-ai/dsh-tool-office` to `@deepseek-ai/dsh-tool-document` (row id `tool-document`, tools `office_*` → `document_*`). The `teacher` preset still referenced the removed package, so the host preset audit refused to mount the whole preset and the mode disappeared from the preset menu. The preset row now uses `tool-document`, and the new `tool-cordis` row from the 0.3.0 standard preset is added.
- The teacher preset otherwise matches the shipped 0.3.0 standard declaration (the persona, the teacher skill root and `tool-fs.applyPatch: false` remain intentional differences).
- The exported public sources now include `style.mjs`, `style-state.mjs` and `teacher/styles/manifest.json`; without them the host half cannot load (the style modules were missing from the 0.6.1 source export). In this repository the default style root resolves to the bundled `teacher/styles` directory instead of a local path.

### 0.6.3 packaging and skill-root repair

- `package.json` now lists the whole `teacher/` directory in `files`. `npm pack` contains 22 files including the style manifest and teacher skill references; the previously omitted `teacher/skills/teacher-guidance/references/root-locus.md` is restored.
- `customSkillDirs` no longer relies on the host process working directory. It is a `!!js` expression that resolves this installed package from the profile loader `baseUrl` with Node `createRequire`, then points at the bundled `teacher/skills` directory.

Verified on DSH 0.3.0-rc.1: the preset audit lists the teacher preset without errors, the Web client shows the Teacher mode in the preset menu, switching to it renders the teacher UI, and a real model reply is routed through the teacher renderer. Rechecked on DSH 0.3.0-rc.2 (2026-12-15): the teacher preset audit has no broken diagnostic, and `npm test` gives 47 tests: 31 passed, 16 skipped (no external textbook library configured), 0 failed. See the version notes in this README history below.

## Build and test

Use Node.js 22 or later. The UI has no added runtime dependencies. The portable desktop declaration builder uses `yaml@2.9.0`, pinned in the lockfile.

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm test
```

`build.mjs` combines `client-source.cjs`, `protocol.mjs` and `highlight.mjs` into `lib/client.js`. The browser artifact is generated; edit the sources and rebuild. Protocol and desktop composition tests run without connecting to a model or launching the client.

## Optional offline browser test

The exported browser test uses synthetic DOM and does not call a model, open the user's client or require private integration recordings. Use a Python virtual environment and the pinned requirements:

```sh
python -m venv ./local-generated/venv
# Activate that environment using your platform's standard command.
python -m pip install -r test/requirements-browser.txt
python -m playwright install chromium
python -B test/highlight-browser.py --output ./local-generated/highlight-test
```

To use an installed Chromium or Edge instead of downloading a browser, pass `--browser /path/to/browser`. Test output remains ignored local material. Playwright and its Python dependencies are pinned separately from the UI and YAML builder.

## Teacher sources and the optional mode builder

The included `teacher/` directory contains an explicit snapshot of the selected teaching sources: a shared core, an optional formula-and-meaning style, and a small guidance skill with a mathematical reference. It contains no lecture transcript or provider runtime. Change these sources in your own project if you want a different teaching approach. Since 0.6.0 the plugin registers the `teacher` preset itself; the optional builder below exists for users who want to generate a separate mode bundle from their own standard-preset snapshot.

```sh
node desktop/build.mjs --asar /path/to/installed/resources/app.asar --teacher-source ./teacher --output ./local-generated/teacher-modes
```

The builder reads the installed application's standard preset declaration as data. It preserves standard plugins and tagged runtime expressions, changes the persona prefix and skill roots, and verifies the resulting mode bundle against those allowed changes. It writes a separate local bundle; it does not install it, modify the application, or launch a client.

Install this source candidate and, if generated, the mode bundle through your own desktop plugin manager. The plugin registers a single `teacher` preset; the optional formula-and-meaning style is selected inside that mode. Generate the bundle for your installed version; an unknown standard-preset shape is rejected rather than guessed. The builder was developed against the desktop standard declaration layout used by 0.3.0-rc.1 and may need review on later releases.

Keep the teacher source directory in place because generated skill roots use its local absolute path. After moving sources or updating the desktop application, generate a fresh bundle in a new empty directory. Keep generated local bundles out of the public source archive.

## Use

Select the Teacher mode for a new conversation; switch the teaching style from the style control in the input bar. After an answer finishes, select the passage, right-click the selection and choose Copy or Ask from the same menu. The menu also includes teaching feedback, Textbook Study, Resume and Save Continuation. Feedback starts an editable question at the selected passage and uses the same inline reply route, including folding, withdrawal and rewriting. Submit the question; its reply appears by the original passage. Select text in a reply and right-click again for a nested question. While the model is answering, inline submission pauses. Text uses a subtle background; a selected KaTeX formula receives one background around the formula.

Replies start expanded. Click the small rotating triangle beside the reply label to collapse or expand its answer; the question and action buttons remain visible. Space and Enter work on the toggle, and reduced-motion preferences are respected. Nested replies have independent disclosure state. Navigation from the quoted source opens the target reply and its enclosing branches. Disclosure is visual only: content stays in the session and model context. Its preference is cached only for the current plugin lifetime; reloading starts expanded.

Each reply offers Withdraw and Rewrite. Rewrite opens the previous question for editing; cancelling leaves the old reply in place. Submitting withdraws the old branch before requesting a new reply. Withdrawal includes nested follow-ups while preserving the source answer, siblings and independent later conversation. Public host commands replace the selected current model-surface ranges with empty control messages and persist withdrawal metadata; the original session log stays intact. A target already folded into a compacted summary is rejected because selective removal from that summary is not supported. Restart the desktop application after installing this version so its host commands load.

Question IDs, source-message IDs, quotations and position hints persist in ordinary host user-message envelopes. The renderer reconstructs the association from the session history rather than creating a separate learning profile. Missing sources, failed submission and interrupted answers retain visible feedback. The teacher's response is still subject to factual error; UI tests do not establish teaching quality or learner mastery.

The quoted passage may include sensitive information. The selected quotation, necessary original answer and relevant prompt are sent to the host model through the usual conversation. The plugin introduces no additional telemetry or external storage.


## Optional textbook study bridge

Teacher conversations expose a Textbook Study action in the input bar. With a configured local material library, select a book node or a range of 1–3 PDF pages, optionally attach the relevant course records and teaching preferences, preview the request, then ask the current host model to propose a short plan and begin teaching.

Copy study.example.json to study.local.json and set paths for your own compatible textbook-question-trial material implementation, material library and Markdown course records. This export includes the adapter, not the existing material project, private library, PDFs, OCR runtime or learning records. The bridge uses that project's Library interface. Python with PyMuPDF/Pillow is required; scanned pages use a separately installed local OCR environment. Existing valid text and formula caches are reused; preparation does not call a model.

The profile is an on-demand view of explicitly configured records, not a separate progress database. You can disable it. Preview data persists in the local host command log; starting the lesson sends the selected prompt to the current model. Source paths allow that host's existing tools to verify local material when needed. The first interface supplies node/text context; a complete original-page reader is not included.

Manual continuation notes are saved in one marked section of the selected course record, preserving the other content and backing it up locally before writing. The section also stores the selected book, PDF range, node and user goal/time conditions. Resume reads only the selected course and restores those fields for review before preparing another request; it preserves the current profile opt-out. Legacy notes can restore an exact unique title and starting page. Locator metadata stays local and is removed from the profile sent to the model. The next request prioritizes the readable continuation within the bounded profile budget. No click, reading action or teacher example automatically becomes evidence of mastery. Restart the host after installing this version to load its commands.

The material integration tests require SMZ_STUDY_TOOL_DIR pointing to a compatible local material project, or materialToolDir from your private study.local.json. Without that configuration, those 13 Node and 6 Python tests explicitly skip; protocol, request-summary and portable desktop tests still run. To run the Python checks after configuring dependencies:

python -B test/test_study_materials.py

## Source scope and maintenance

- `client-source.cjs`: UI interactions and rendering.
- `highlight.mjs`: quotation ranges and their presentation.
- `protocol.mjs`: durable envelope, branch association and withdrawal planning.
- `index.js`: host withdrawal, state-sync and study commands.
- `study-client.cjs`, `study-host.mjs` and `study-materials.py`: local textbook and selected learning-record adapter.
- `build.mjs`: reproducible browser bundle.
- `desktop/build.mjs`: portable local mode generation.
- `test/`: host-independent regression tests.
- `scripts/check-public.mjs`: source allowlist, local-data checks and dependency checks.

Private sessions, recordings, screenshots, machine-specific integration reports and locally generated declarations are outside this export. The desktop application's source and runtime are read from its installed archive during local generation and are not redistributed.

The export is a snapshot, not a second maintained version of the original project. Regenerate a new candidate after source changes. See [CONTRIBUTING.md](CONTRIBUTING.md) for review expectations and [LICENSE-NOTICE.md](LICENSE-NOTICE.md) for the pending license decision.

## Design references

The context-menu behavior was informed by [Radix Context Menu](https://github.com/radix-ui/primitives/blob/main/packages/react/context-menu/src/context-menu.tsx); reply editing and withdrawal entry points were informed by the [Hypothesis annotation action bar](https://github.com/hypothesis/client/blob/main/src/sidebar/components/Annotation/AnnotationActionBar.tsx). These are design references; their source code and frameworks are not bundled here.
