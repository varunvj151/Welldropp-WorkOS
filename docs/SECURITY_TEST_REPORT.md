# Security review and regression evidence · 29 December 2026

The baseline is 2551758 on production-readiness. [Test evidence](TEST_REPORT.md) distinguishes isolated execution from code inspection. Administrative permissions do not override ownership of a private unlinked upload or another person's session. Both roles require an active session and completed first-login change for business modules. Public authentication calls still require valid credentials. Access is determined on the server.

## Permission matrix

Each pair is ADMIN / WORKER. A dash means no corresponding operation. "Scoped" means the rule in the last column. The directory, team roster and standings are shared features. Confirm their intended audience with the employer before using real records.

| Feature | Read | Create | Update | Delete | Approve | Access to others |
|---|---|---|---|---|---|---|
| Profile and session | own / own | login / login | own / own | own sessions / own sessions | — | Workforce controls are separate |
| Workforce | full / limited | yes / no | yes / no | yes / no | — | Worker sees active directory fields, excludes private contact details |
| Departments, positions, teams | shared / shared | yes / no | yes / no | scoped / no | — | Company organization and roster shared. Position editing and deletion have no route |
| Projects, milestones, sprints, documents | all / scoped | yes / no | yes / no | scoped / no | — | Project ownership, contributors, active membership or assigned team. Document creation only |
| Task definition and assignment | all / scoped | yes / no | yes / no | scoped / no | — | Workers see assigned, primary or reviewer tasks. Scored tasks protected |
| Progress, blockers, extensions, subtasks, comments | all / scoped | yes / scoped | yes / scoped | — | yes / no | Task participants. Blocker resolution and extension decisions require admin. Mentions checked |
| Submissions and reviews | all / scoped | yes / assigned | review / no | — | scoped / no | One pending per task. A submitter cannot review their own submission |
| Files | scoped / scoped | yes / yes | link / link | — | — | Uploader before linking. Current task authorization and stored reference after linking |
| Research | all / project | yes / project | yes / scoped | yes / no | — | Creator or coauthor in current project, validate destination and supplied participants |
| VisionLab | all / project | yes / project | yes / scoped | — | deploy / no | Versions and annotations within project. Linked entities checked. Production model stage restricted |
| Performance | all / self | adjustments / no | — | — | — | Shared config and achievements. Other employees' ledgers and summaries require admin |
| Leaderboard | shared / shared | — | — | — | — | Period standings |
| Notifications and preferences | own / own | device / device | own / own | device / device | — | Inbox is per user. Registration bound to session |
| Announcements | all / scoped | yes / no | — | — | — | Company, team or department audience |
| Reports and audit | all / own dashboard | — | — | — | — | Admin analytics, exports and audit logs |

## Route inventory

Express exposes 100 explicit HTTP routes. Public GET /live and GET /health sit outside the prefix. The table covers all 98 mounted REST routes relative to the configured prefix. Both indicates authentication with the restrictions above. The optional summary parameter is part of one route. Implicit HEAD and CORS handling are excluded. The integration sweep issues 96 anonymous requests expecting 401 and 43 worker requests expecting 403. It identifies the registered route patterns from source and checks the responses over HTTP. It does not establish all field-level rules or exercise every successful mutation.

| Module | Access | Methods and paths |
|---|---|---|
| announcements | ADMIN | `POST /announcements/` |
| announcements | Both | `GET /announcements/` |
| auth | Both | `POST /auth/logout`, `POST /auth/revoke-all`, `GET /auth/me`, `PATCH /auth/me`, `POST /auth/change-password` |
| auth | Public | `POST /auth/login`, `POST /auth/refresh` |
| departments | ADMIN | `POST /departments/`, `PATCH /departments/:id`, `DELETE /departments/:id`, `POST /departments/positions` |
| departments | Both | `GET /departments/`, `GET /departments/positions/list` |
| files | Both | `GET /files/status`, `POST /files/upload`, `POST /files/upload-multiple`, `GET /files/download/:id` |
| leaderboard | Both | `GET /leaderboard/` |
| notifications | Both | `GET /notifications/status`, `GET /notifications/`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`, `POST /notifications/device-tokens`, `DELETE /notifications/device-tokens`, `GET /notifications/preferences`, `PATCH /notifications/preferences` |
| performance | ADMIN | `POST /performance/adjustments` |
| performance | Both | `GET /performance/config`, `GET /performance/summary/:userId?`, `GET /performance/ledger`, `GET /performance/achievements` |
| projects | ADMIN | `POST /projects/`, `PATCH /projects/:id`, `POST /projects/:id/milestones`, `PATCH /projects/:id/milestones/:milestoneId`, `POST /projects/:id/documents`, `DELETE /projects/:id/milestones/:milestoneId`, `DELETE /projects/:id` |
| projects | Both | `GET /projects/`, `GET /projects/:id` |
| reports | ADMIN | `GET /reports/admin-dashboard`, `GET /reports/analytics`, `GET /reports/export/:type`, `GET /reports/audit-logs` |
| reports | Both | `GET /reports/worker-dashboard` |
| research | ADMIN | `DELETE /research/:id` |
| research | Both | `GET /research/`, `GET /research/:id`, `POST /research/`, `PATCH /research/:id` |
| sprints | ADMIN | `POST /sprints/`, `PATCH /sprints/:id`, `DELETE /sprints/:id` |
| sprints | Both | `GET /sprints/` |
| tasks | ADMIN | `POST /tasks/`, `PATCH /tasks/:id`, `POST /tasks/:id/reassign`, `POST /tasks/:id/duplicate`, `POST /tasks/:id/blocker/resolve`, `POST /tasks/:id/extension-request/:requestId/decide`, `POST /tasks/:id/review`, `DELETE /tasks/:id` |
| tasks | Both | `GET /tasks/`, `GET /tasks/:id`, `PATCH /tasks/:id/progress`, `POST /tasks/:id/blocker`, `POST /tasks/:id/extension-request`, `POST /tasks/:id/subtasks`, `PATCH /tasks/:id/subtasks/:subtaskId`, `POST /tasks/:id/comments`, `POST /tasks/:id/submit` |
| teams | ADMIN | `POST /teams/`, `PATCH /teams/:id`, `DELETE /teams/:id`, `POST /teams/:id/members`, `DELETE /teams/:id/members/:userId` |
| teams | Both | `GET /teams/` |
| visionlab | ADMIN | `POST /visionlab/models/:id/deployments` |
| visionlab | Both | `GET /visionlab/datasets`, `POST /visionlab/datasets`, `POST /visionlab/datasets/:id/versions`, `POST /visionlab/datasets/:id/annotations`, `GET /visionlab/models`, `POST /visionlab/models`, `GET /visionlab/runs`, `POST /visionlab/runs`, `GET /visionlab/compare` |
| workforce | ADMIN | `POST /workforce/`, `GET /workforce/:id`, `PATCH /workforce/:id`, `POST /workforce/:id/transfer`, `POST /workforce/:id/deactivate`, `POST /workforce/:id/reactivate`, `POST /workforce/:id/reset-credentials`, `DELETE /workforce/:id` |
| workforce | Both | `GET /workforce/` |

## Findings and regression evidence

* **Evidence**. The old viewer attached a bearer to arbitrary URLs. New clients accept only a fixed relative path and a 24-character lowercase hex identifier. All credentialed HTTP uses the API origin and refuses redirects. Release endpoints must share a public Render HTTPS origin. Invalid references, schemes, traversal, private and external destinations fail before a request. Mocked redirects produce no request to their targets. Project and evidence links are metadata, never download inputs. No application bearer is sent to the S3 client. Verify redirect policy and multipart handling on real Android.
* **Ownership**. Integration tests exercise unauthenticated upload/download, unknown or inaccessible resources, spoofed metadata, cross-owner binding, task access, malformed types, oversized payloads, failed multipart writes and cleanup. Limits are eight MiB per production file, five files per batch and two active transfers per process. File signatures and text checks are screening only. They cannot prove a document or archive is safe to open. No antivirus or deep archive inspection is included.
* **API**. Membership checks cover Research, dataset versions, linked models, comparisons, annotations, authors, project removal and disabled teams. Tests also check self-review denial, retry conflicts and announcement suppression. Allowed paths and cross-user denials cover assignment, comments, reports and decisions. Rejected attempts check stored rows in critical races. Responses use 400 for invalid input, 401 for invalid credentials, 403 for insufficient permissions or deactivation, 404 to conceal inaccessible files or scoped objects, 409 for stale state and 503 for unavailable dependencies.
* **Sessions and realtime**. Algorithm, issuer, audience, expiration, token type, subject, version and session checks run alongside current account state. Refresh consumption is conditional on the previous hash and identifier. Concurrent replay invalidates active credentials. Logout removes a session. Deactivation and credential changes revoke sessions. Socket tests cover bad and expired handshakes, expiry while connected, temporary-password restriction, invalid subscriptions and unknown events, multiple clients, private delivery, reconnect after rotation, live membership removal, logout, deactivation and reconnect denial. The deployment assumes a single Socket.IO process. Cross-process instant disconnect and external delivery races are untested.
* **Offline**. Mocked native storage tests switch from A to B and back. Caches and pending requests are scoped to API and verified account, interrupted requests retain keys, and synchronization stops on identity change. No first-login adoption of unowned legacy records. Tokens use SecureStore on Android and sessionStorage for web development. AsyncStorage is not encrypted by this change. A compromised device, user-exported files, picker caches and process death during sharing remain outside the isolation guarantee. Cold launch needs a verified profile before showing cached data.
* **Logging and Git**. A canary test verifies omission of error, stack, path, token and password fields. Checked changed paths and contents for private keys, credential-bearing MongoDB URLs, JWTs, common provider key formats and assigned secret literals without printing matches. Removed two literal negative-test inputs. No flags remained. Checked additions, lockfiles, ignored secrets and deletion list. Pattern checks do not cover historic commits, provider logs or every secret format.

## Dependency review

The original mobile production scan reported seven package findings. The rows below represent packages, so an inherited advisory appears under its parents too. Versions are from the original and final locks. Reachability is based on source and dependency review. All seven cleared in the final production and development-inclusive npm audits. Expo SDK 58, native SVG and fingerprint direct versions were retained. Targeted overrides changed major transitive versions. Recheck upstream ranges and remove overrides once supported versions resolve normally.

| Original package | Severity and relationship | Advisory and reachability | Installed action and status |
|---|---|---|---|
| css-what 6.2.2 | Moderate, transitive | [4x64](https://github.com/advisories/GHSA-4x64-245j-54h4), [2xp8](https://github.com/advisories/GHSA-2xp8-p559-r942), [9j36](https://github.com/advisories/GHSA-9j36-46c5-8qff). Selector parsing. No user-controlled SVG markup path found | 8.1.0 via css-select, cleared |
| domutils 3.2.2 | High, transitive | [42h4](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [qx47](https://github.com/advisories/GHSA-qx47-vpjg-465w), [f3vc](https://github.com/advisories/GHSA-f3vc-4w2g-4762), [5pwf](https://github.com/advisories/GHSA-5pwf-qwq7-cwxj), [pvqx](https://github.com/advisories/GHSA-pvqx-4ghw-x6gp), [67qx](https://github.com/advisories/GHSA-67qx-9g9r-35qr). Deep or wide document processing. No untrusted feed path found | 4.1.2, cleared |
| css-select 5.2.2 | High, transitive | Inherits the two parser chains above. Static chart primitives use no remote selectors | 7.0.0 under react-native-svg, cleared |
| react-native-svg 15.16.0 | Moderate, direct | Via css-select. Rendering dependency present, untrusted XML rendering not observed | Retain native module, patch child, cleared |
| minimatch 10.2.6 | Moderate, transitive | [g3hv](https://github.com/advisories/GHSA-g3hv-75wg-m249), [c859](https://github.com/advisories/GHSA-c859-jr93-m5j4). Pattern handling in developer tooling, no employee input identified | 11.0.30 for affected branches, also replaces development 9.0.9. Unaffected 3.1.5 remains. Cleared |
| @expo/fingerprint 0.22.0 | Moderate, transitive | Via minimatch in project fingerprinting, build-time files | Retained with patched matcher, cleared |
| expo 58.1.5 | Moderate, direct | Via fingerprint chain in tooling | SDK retained, cleared |

**Backend**. The authenticated multipart routes reached the direct dependency Multer 1.4.5-lts.2. CVE-2026-77078 is a high-severity denial of service involving multipart field names. The locked version was below 2.3.0, the first [published fixed version](https://github.com/advisories/GHSA-wc9g-mqfw-jrwm) despite a zero-result backend npm scan. Installed Multer 2.5.0 and types 2.3.0. Multipart regression tests passed. No live denial-of-service testing was performed.

**Development dependencies**. An intermediate inclusive mobile scan returned 13 findings, including [parse5](https://github.com/advisories/GHSA-wp8c-jm64-5g84) and [glob](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4). A proposed glob version was unavailable and the next candidate had [another glob advisory](https://github.com/advisories/GHSA-qxr8-q827-836c). The final lock uses parse5 8.1.1 and glob 15.0.19 for affected branches. Both projects returned zero findings with and without dev dependencies. Jest's optional watch tooling still reports a peer-version warning. Jest, typechecking and Expo Android JS export passed. Native rendering and live fingerprint/build behavior remain unverified.

See [open gates](DEPLOYMENT_READINESS.md) for provider, operating and legacy-data risks. Zero audit findings do not establish absence of vulnerabilities.
