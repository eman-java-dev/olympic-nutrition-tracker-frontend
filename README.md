# Olympic Nutrition Tracker Frontend

Olympic Nutrition Tracker is an Angular application for managing athlete profiles, coaches, consultations, and nutrition entries. It provides English and French interfaces and uses the [Spring Boot API](https://github.com/eman-java-dev/OlympicNutritionTracker-Backend) for authentication and data.

[Open the live application](https://olympic-nutrition-tracker-frontend.onrender.com) · [Check API reachability](https://olympicnutritiontracker-backend.onrender.com/healthz)

The [package manifest](package.json) targets Angular 17.3. The [lockfile](package-lock.json) resolves Angular core 17.3.12, Angular CLI 17.3.17, TypeScript 5.3.3, and RxJS 7.8.2.

## Screenshots

**Home screen**

![Olympic Nutrition Tracker home screen with navigation and a video hero](src/assets/screenshots/home-page.png)

**Sign-in screen**

![Olympic Nutrition Tracker sign-in form in French](src/assets/screenshots/signin-page.png)

## Routes and permissions

| Route | Screen |
| --- | --- |
| `/signin` | Sign-in form. The root path and unknown paths redirect here. An authenticated user is directed to the home screen. |
| `/home` | Protected home screen with links to the main features. |
| `/athletes` | Athlete profiles and coach assignment controls. |
| `/coaches` | Coach directory and administration controls. |
| `/nutrition` | Nutrition entries, personal meal registration and staff controls. |
| `/consultations` | Consultation schedules and management controls. |

`authGuard` protects `/home`, `/athletes`, `/coaches`, `/nutrition`, and `/consultations` and redirects unauthenticated users to `/signin`. The `/signin` route uses `guestGuard` to redirect authenticated users to `/home`. The root path and unknown paths redirect to `/signin`. [Angular route definitions](src/app/app.routes.ts)

| Role | Available interface actions |
| --- | --- |
| `ADMIN` | Manage athletes and coaches, assign coaches, and create, update, or delete nutrition entries and consultations. |
| `COACH` | View assigned athletes and browse the coach directory. Create or update nutrition entries for assigned athletes and create or update their own consultations in that scope. |
| `ATHLETE` | Register meals for the linked athlete. Read that profile, its nutrition entries and consultations, and the coach directory. |

The interface uses the account role to control which actions are visible. The backend enforces authorization and record scope, including coach assignments. `ATHLETE` accounts need a matching athlete profile link to access their records. `COACH` accounts need a matching coach profile link to access the records of their assigned athletes. `ADMIN` access requires no profile link.

## US-01 – Register a meal

Sign in as an ATHLETE linked to a profile and open `/nutrition`. Enter a date, a meal description and whole, nonnegative grams of protein, carbohydrates and fat. The form previews energy (4, 4 and 9 kcal/g respectively). For example, 20 g, 50 g and 10 g yield 370 kcal. Save and check the new entry in the list. You can record several meals on the same day.

The form sends `date`, `notes`, `protein`, `carbs` and `fat` to `POST /api/nutrition-entries/meals`. The server identifies the athlete and computes calories. ADMIN and COACH use the separate staff controls.

## Local development

To reproduce the audited Angular 17.3 build, use Node.js `20.20.2` and npm. Angular 17 is no longer supported, and Node.js 20 has reached end of life. A coordinated framework and runtime upgrade is separate follow-up work. [Angular version compatibility](https://angular.dev/reference/versions) · [Node.js end-of-life releases](https://nodejs.org/en/about/eol)

From the repository root:

```sh
npm ci
npm start
```

The development server opens `http://localhost:4200` and sends API requests to `http://localhost:8080/api`. Set up and start the [backend service](https://github.com/eman-java-dev/OlympicNutritionTracker-Backend) with a local MySQL database before signing in.

## API configuration and Render

| Build | API base |
| --- | --- |
| Development | `http://localhost:8080/api` in [environment.ts](src/environments/environment.ts) |
| Production | `https://olympicnutritiontracker-backend.onrender.com/api` in [environment.prod.ts](src/environments/environment.prod.ts) |

The [Angular build configuration](angular.json) selects the production environment file for a production build. The API base is part of the public JavaScript bundle. Update the environment file and rebuild if the backend moves.

```sh
npm run build -- --configuration production
```

The deployed frontend is served over HTTPS as a Render Static Site. For a corresponding deployment, build from the repository root with `npm ci` and the production build command, publish `dist/app`, and rewrite Angular paths from `/*` to `/index.html` so that a route can be opened directly or refreshed. Angular sends API requests directly to the separate Render backend by absolute URL. [Render routes and rewrites](https://render.com/docs/redirects-rewrites)

The API must allow the exact frontend origin, `https://olympic-nutrition-tracker-frontend.onrender.com`, in its `CORS_ALLOWED_ORIGINS` settings. Requests use `Content-Type` for JSON and `Authorization` for bearer tokens. The backend handles CORS preflights for cross-origin requests.

## Authentication and browser security

The sign-in form posts `username` and `password` to `/api/auth/login`. The API supplies the username, role, and JWT. Angular keeps the session in browser local storage, attempts to clear it on sign-out or expiry, and drops rejected sessions after an authenticated request receives HTTP `401`. The interceptor attaches the bearer token only to protected requests under the configured API origin and path.

The frontend uses the token expiry and role for navigation and display. The backend verifies token signatures and enforces permissions. Keep database credentials and JWT signing keys in backend runtime configuration.

## Verification and remaining work

Run with Chrome installed and Node.js 20.20.2 (the CI version).

```sh
npm ci
npm test
npm run build -- --configuration production
```

The Angular test target runs Jasmine through Karma in ChromeHeadless once with coverage. The Phase 5 baseline has 24 tests covering sessions, guards, the HTTP interceptor, language preferences, workflows and meal registration. Karma serves `side.mp4` from the test assets. Inspect `coverage/junit.xml`, `coverage/index.html`, `coverage/coverage-summary.json` and `coverage/lcov.info`. The production build writes to `dist/app/`. GitHub Actions separates production builds from the test reports workflow for develop.

Browser comparisons with simulated data are separate from npm test. Registration is currently API-only. SEC-01 awaits release review. Restoration requires a matching non-secret session cookie and a successful GET /api/auth/session. Logout and account replacement send the previous JWT to POST /api/auth/logout. Other open tabs receive a sign-out notification through BroadcastChannel. Clear site data on shared devices if revocation cannot be confirmed.

Run `npm run lint` for ESLint checks across src, including tests. The develop workflow runs lint before building. Warnings fail the check.

## Git workflow

The stable branch is `main`. Start each change from the latest `develop` revision and open a focused pull request back into `develop`. Use a separate reviewed pull request from `develop` to `main` for a release.

Use lowercase English words separated by hyphens. Include the real issue or story identifier when one exists. The following names are examples.

| Branch | Purpose |
| --- | --- |
| `feature/athlete-registration` | Deliver a user story |
| `fix/browser-storage-unavailable` | Correct a reproducible defect |
| `test/coach-permissions` | Extend automated coverage |
| `ci/develop-checks` | Change continuous integration |
| `docs/git-workflow` | Update documentation |
| `chore/redundant-comments` | Maintain code without changing behavior |

From a clean checkout, run `git fetch origin`, then `git switch -c feature/athlete-registration origin/develop`. Commit only the files for that change and publish with `git push -u origin feature/athlete-registration`.

Write commits as `type(scope): short imperative summary`. The scope is optional. Use `feat`, `fix`, `test`, `ci`, `docs`, `refactor` or `chore`. For example, `test(auth): cover expired sessions`.

Describe the user impact, acceptance criteria and verification results in the pull request. For fixes, include reproduction steps and a regression check. Review the diff and CI results before integration. Keep credentials, private backups and local data out of Git. Preserve authorship and published history.
