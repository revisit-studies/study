Tech Stack
- Yarn
- React 18
- TypeScript
- Vite
- Mantine UI
- Firebase or Supabase as storage and database backends (.env selects the engine)
- Redux for state management with our in-house library Trrack.js for provenance tracking
- Lodash usage is restricted to: debounce, throttle, isEqual, merge
- React Router for routing
- ESLint and the Airbnb style guide for code quality

- Format any repository JSON file with `./autoformat.sh <path>`; omit the path to format all tracked and non-ignored JSON files. It expands arrays and objects to the repository's multiline JSON style and keeps a final newline.
- Running `yarn serve` formats saved JSON files and applies ESLint fixes to saved JS/TS source files under `src/` from any editor or tool. Use `yarn watch:format` without a dev server. The formatter preserves JSON tokens and supports YAML in study configs.
- The pre-commit hook formats staged JSON and applies ESLint fixes to staged JS/TS. The pre-push hook checks all JSON in each outgoing branch tip and lints changed source files. CI checks JSON formatting and source lint on the checkout. Install dependencies with Yarn to activate the Git hooks.
- ESLint only applies safe automatic fixes. Resolve any remaining lint errors manually and run `yarn lint`.

Purpose
The ReVISit project aims to create a robust platform for conducting and analyzing user studies focused on interactive data visualization tools. By leveraging modern web technologies and state management solutions, ReVISit provides researchers with the necessary tools to design, deploy, and evaluate visualization interfaces effectively.

The goal is to expand the scope of user studies beyond the visualization community, making it easier for researchers from various fields to conduct studies on interactive data visualizations. This means we need state management that can handle complex interactions and data flows, as well as a user-friendly interface for both study designers and participants.

Verbiage
- "Study Designer": The individual who creates and configures the user study.
- "Participant": The user who takes part in the study.
- "Analyst": The individual who reviews and analyzes the data collected from the study, both in the platform and externally.
- "Study Config": The configuration file that defines the parameters and settings of a user study.

Study Configs
The study configurations are defined in JSON files with schemas. These configs specify various aspects of the study, including the visualization tools to be used, the tasks participants need to complete, and the data sources involved. You can find the full definition of the study config schema in the TypeScript file at src/parser/types.ts. The answers and participant data specifications are stored separately from the study config to allow for flexibility in data collection and analysis, at src/store/types.ts. Study config JSON files live in the public folder under the /public/{studyName}/config.json path.

Custom Form Elements
Use a custom form element (a response with `"type": "custom"`) whenever a study needs an input the built-in responses don't offer, rather than building the input into a React or HTML stimulus: it gets validation, grading, saving, provenance and replay like any built-in response. Use a stimulus only when the answer comes from interacting with the stimulus itself (for example, clicking a bar in a chart). To only change a built-in response's validation or scoring, give it a `path` to a module exporting `validate` or `score`; to reuse the same built-in questions, use a base component. See `public/demo-custom-form-elements/` (with unit tests) and https://revisit.dev/docs/designing-studies/custom-form-elements/ for details.
- The component is the default export of a file under `src/public/`, and the response's `path` is relative to `src/public/`, not `public/`.
- Store the whole answer through `field.setValue` on every change (and call `field.onBlur` when an interaction ends), and render only from `value` and `parameters`, so provenance and replays can reproduce the element.
- reVISit draws no prompt, required marker or error around the element. Wrap it in Mantine's `Input.Wrapper` with `InputLabel` (`src/components/response/InputLabel.tsx`).
- Replays render it with `disabled` and `isAnalysis` set. Keep the answer readable there: don't dim when `isAnalysis` is true, prefer `readOnly` over `disabled` for Mantine inputs, and override a disabled Mantine `Slider`'s hidden thumb with `styles={{ thumb: { display: 'flex' } }}`.
- ESLint ignores `src/public/**`; lint these files with `npx eslint --no-ignore <paths>`.

Documentation Links
Use unversioned `https://revisit.dev/docs/…` URLs for user-facing links to Current. For content scheduled for promotion, verify the destination and any heading anchor in Next and keep the link pointed at Current. Keep existing study links when a docs redirect preserves their destination. Update the link when it should point to a different page or section.

Imported Libraries
We provide several libraries to facilitate the development of user studies, such as vlat, mini-vlat, nasa-tlx, color-blindness, and more. These libraries are components and sequences that are defined in public/libraries/. Each library has its own folder containing the necessary code and assets. Use only libraries that exist under public/libraries/ (no ad-hoc local component imports in study configs). You can import these libraries into your study configs to enhance the functionality and user experience of your studies by adding the libraries to the top level `importedLibraries` field in the study config, and then referencing the components in the `baseComponent` field or in sequences and the sequences in the `sequences` field. When referencing the components and sequences use the following syntax `"$libraryName.components.componentName"` and `"$libraryName.sequences.sequenceName"` respectively.

Adding Libraries
When adding a new library, place the library and its assets under `public/libraries/<library-name>/`. Each library (except internal test-only libraries, which are excluded from docs and example generation) also needs a corresponding example study under `public/library-<library-name>/`, which you can generate by running `yarn generate-library-examples`. The library config should include a clear `description` and, when applicable, `reference`, `doi`, and `externalLink` values. `reference` values follow IEEE reference style, `doi` values are stored as bare DOI identifiers such as `10.xxxx/xxxxxxx` (no `doi:` prefix or `https://doi.org/`), and `externalLink` points to the canonical project or supporting website. Before submitting a library, verify the citation metadata against an authoritative primary source and confirm that each `doi` and `externalLink` resolves. Generated example studies default to `withSidebar: false`; set it to `true` only when the library actually places elements in the sidebar (for example, responses with `location: "sidebar"`), so that sidebars without content stay closed. Give the example study a readable title in the `ACRONYM: Full Name` form the other libraries use, such as `QUIS: Questionnaire for User Interaction Satisfaction`, and keep that title identical in the example study's `config.json` and in the first heading of its Markdown file.

Note that `yarn generate-library-examples` only scaffolds example studies for libraries that don't have one yet — existing `public/library-*/` folders are left untouched — but it always regenerates the library documentation, both `docsLibraries/` (intended for the documentation repository, titled by directory name) and each example study's Markdown under `public/library-*/assets/` (which keeps any custom title). It also deletes documentation for libraries that have since been removed or skipped, so a stale file cannot reach the documentation repository. There is no need to run `yarn generate-library-docs` separately.

Large Media Assets
Large media for bundled libraries and example studies (videos, large image sets, raw datasets) should not be committed directly to this repository: every file under `public/` is copied into each GitHub Pages deployment (main, dev and every PR preview), which share a 1 GB limit. Put heavyweight assets in the public `revisit-studies/library-assets` repository (library assets at the top level, example-study assets under `studies/<study-name>/`), tag the asset release, and reference files from study/library configs and stimuli with tag-pinned raw GitHub URLs such as `https://raw.githubusercontent.com/revisit-studies/library-assets/v2/...`.

Storage Engines
ReVISit supports multiple storage backends for storing study data, including Firebase and Supabase. This allows researchers to choose the backend that best fits their needs in terms of scalability, ease of use, and integration with other tools. The storage engines are abstracted in the codebase, allowing for easy addition of new storage solutions in the future. The storage engine implementations can be found in src/storage/ directory.

How you should interact with the codebase
When working with the ReVISit codebase, work only with the source code files available to you. If you need an external library, please ask for approval first (and include how well used the library is). Make sure to follow best practices for React and TypeScript development, including proper state management, component structuring, and code documentation. Pay extra attention to lifecycle methods and hooks to ensure optimal performance and avoid memory leaks, including any updates to existing code. If you encounter any issues or have suggestions for improvements, feel free to bring them up for discussion. You can run git commands but don't run them unless asked to. Always check package.json for the scripts available to you for building, testing, and running the project.

GitHub Issues
When adding issues, always add them to the project "Roadmap". If no milestone is specified, put them on "Backlog". For example: `gh issue create --project Roadmap --milestone Backlog`.
After a pull request merges, close each issue it fully resolves as Completed and verify its Roadmap status is Done. Keep the existing milestone unless asked to change it.

Testing
When adding a new feature or modifying code try to maximize unit test coverage. Unit tests should live in a sibling `tests/` folder near the code they are testing, keep the same base name as the tested file with `.spec.`, and use the vitest framework. For example, `src/store/hooks/useReplay.ts` should be tested in `src/store/hooks/tests/useReplay.spec.tsx`. Root-level app specs should live in `src/tests/`. Apply this to both UI/react code as well as non-UI code. For UI code, we use playwright for end-to-end testing. Try to add e2e tests for any new features that involve user interaction. E2E tests are located in the `tests/` directory at the repo root. When adding a Playwright test or modifying existing Playwright test behavior, delegate the smallest relevant local Playwright suite to an agent and run it with Chromium before relying on PR checks. For authorized scoped Playwright runs, use `corepack yarn exec -- playwright test <specs> --project=chromium`; do not run unscoped `yarn test`. You can run unittests locally using `yarn unittest`. Preferred commands are those listed in package.json (e.g., `yarn unittest`, `yarn lint`, `yarn typecheck`, `yarn serve`, `yarn build`).

Playwright reliability

- Wait for the destination trial DOM, not just its URL; reuse `advanceStudyStep`.
- Scope controls to the current response. Await rendered content, accepted answers, and persisted data with retrying assertions; avoid fixed sleeps, immediate counts, forced actions, and swallowed errors.
- Before dragging, await overlay removal; target the intended droppable region, not nested items, and confirm the destination before releasing.
- Preserve scenarios, answers, validation, and replay assertions. Larger timeouts or retries alone are not fixes.
- For persistent flakes, reproduce first, then require ten clean repetitions on unchanged code with retries disabled. Use CPU slowdown when relevant; prioritize failures surviving the first retry. Keep `ci-stress` optional and distinguish local evidence from exact-head CI, including skipped coverage.
- Freeze files during acceptance runs; isolate parallel ports/output, remove temporary probes, and report failed experiments alongside passes.

Parser
When adding new features, sometimes it's required to update the parser and the associated types. The parser is located in src/parser/. The parser is responsible for validating and transforming the study config JSON files into a format that the application can use. When updating the parser, ensure that you also update the corresponding types in src/parser/types.ts to reflect any changes made to the study config schema. Make sure to add unit tests for any new parser functionality to ensure its correctness. Additionally, changes to the parser types will require updates to the generated JSON schema files located in src/parser/. You can regenerate these schema files by running `yarn generate-schemas`.

Sequence
The sequence logic is a crucial part of the ReVISit platform, as it defines the flow of tasks and interactions for participants in a study. A participant's sequence is essentially flattened into a list and navigated through by index. The only exception to this is the dynamic blocks, which function as a nested sequence. The nested sequence has its own index and can be navigated through independently of the main sequence.

DO NOT
- DO NOT add import('...') statements inside src code and test logic, except for the scoped exception below. Import at the top of the file only, even for types.
  - Why: optional libraries can be excluded from a study template. A static import of a module that isn't installed fails the build, but a dynamic `import()` of it only crashes at runtime, in front of a participant. The rule keeps optional libraries from being imported by accident.
  - Exception: `import()` is allowed only to defer a module that is part of the core application, always installed, and not needed for a participant's first page load. Keep these calls in `src/utils/deferredModules.ts` (utility modules) and `src/components/deferredComponents.ts` (`React.lazy` components), and render lazy components inside a `DeferredBoundary`, which shows a loading state and a reload prompt if the chunk fails to download. The current boundaries are: the analysis routes (`StudyAnalysisTabs`), the replay footer and audio analysis (`AnalysisFooter`), `VegaController`, `VideoController`, PDF export (`src/utils/pdfExport.ts`), zip downloads (`jszip`) and YAML config parsing (`yaml`).
  - Still banned: `import()` of optional or template-excluded libraries (including anything under `public/libraries/` or study code), and `import()` in tests (use `vi.mock` and `importOriginal`). Type imports always stay at the top of the file.
- DO NOT add new libraries without approval.

## PR review

When acting as the primary agent for a pull request marked ready for review, inspect the exact head against its base and invoke `$adversarial-review` once when multi-agent support is available. Do not invoke this rule from a spawned reviewer, another subagent, or an automated review on GitHub. The skill owns the detailed review contract, exhaustive follow-up passes, evidence requirements, and fallback behavior.
