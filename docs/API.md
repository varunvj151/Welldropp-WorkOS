# WellDropp WorkOS — REST API & Socket.IO Reference

Base URL: `/api/v1` (all protected routes require `Authorization: Bearer <accessToken>`).

## REST Endpoints

| Module | Method | Route | Role | Purpose |
|---|---|---|---|---|
| Health | GET | `/health` | Public | DB, FCM & storage readiness |
| Auth | POST | `/auth/login` | Public | Sign in (email or `empId`) |
| Auth | POST | `/auth/refresh` | Public | Rotate refresh token (reuse revokes all sessions) |
| Auth | POST | `/auth/logout` | Auth | Revoke refresh & push token |
| Auth | POST | `/auth/revoke-all` | Auth | Revoke all device sessions |
| Auth | GET/PATCH | `/auth/me` | Auth | Profile & theme preference |
| Auth | POST | `/auth/change-password` | Auth | Mandatory first-login or self password update |
| Workforce | GET | `/workforce` | Auth* | Directory (*Worker sees minimal active fields) |
| Workforce | POST | `/workforce` | ADMIN | Create employee w/ one-time temp password |
| Workforce | GET/PATCH | `/workforce/:id` | ADMIN | Profile + work history / update |
| Workforce | POST | `/workforce/:id/transfer` | ADMIN | Dept / position / primary team transfer |
| Workforce | POST | `/workforce/:id/deactivate` | ADMIN | Deactivate + immediate session/token revocation |
| Workforce | POST | `/workforce/:id/reactivate` | ADMIN | Reactivate employee |
| Workforce | POST | `/workforce/:id/reset-credentials` | ADMIN | Generate one-time temp password + revoke sessions |
| Departments | GET/POST/PATCH | `/departments` | Auth/ADMIN | Departments & `/positions` CRUD |
| Teams | GET/POST/PATCH | `/teams`, `/:id/members` | Auth/ADMIN | Teams & primary/additional allocations |
| Projects | GET/POST/PATCH | `/projects`, `/:id/milestones`, `/:id/documents` | Scoped/ADMIN | ProjectHub CRUD & progress recalculation |
| Sprints | GET/POST/PATCH | `/sprints` | Scoped/ADMIN | Sprint boards |
| Tasks | GET | `/tasks` | Scoped/ADMIN | Workers see ONLY assigned/reviewed tasks |
| Tasks | POST/PATCH | `/tasks`, `/:id` | ADMIN | Create/edit tasks |
| Tasks | POST | `/tasks/:id/reassign`, `/:id/duplicate` | ADMIN | Reassign / duplicate |
| Tasks | PATCH | `/tasks/:id/progress` | Scoped | Update progress/checklist (workers blocked from `COMPLETED`) |
| Tasks | POST | `/tasks/:id/blocker`, `/:id/blocker/resolve` | Scoped/ADMIN | Blocker report & resolution |
| Tasks | POST | `/tasks/:id/extension-request`, `/:reqId/decide` | Scoped/ADMIN | Deadline extension workflow |
| Tasks | POST/PATCH | `/tasks/:id/subtasks`, `/:id/comments` | Scoped | Subtasks & mentions comments |
| Tasks | POST | `/tasks/:id/submit` | Scoped | Evidence submission w/ `idempotencyKey` |
| Tasks | POST | `/tasks/:id/review` | ADMIN | Atomic approval/revision/rejection + score ledger |
| Performance | GET | `/performance/summary/:userId?`, `/ledger`, `/config`, `/achievements` | Scoped/ADMIN | Metrics & immutable score history |
| Performance | POST | `/performance/adjustments` | ADMIN | Manual bonus/reversal (reason required) |
| Leaderboard | GET | `/leaderboard?period=&category=&scope=` | Auth | Period-specific rankings |
| Notifications | GET | `/notifications`, `/status`, `/preferences` | Auth | Inbox, unread count, FCM state |
| Notifications | PATCH/POST | `/notifications/:id/read`, `/read-all`, `/preferences` | Auth | Mark read & prefs |
| Notifications | POST/DELETE | `/notifications/device-tokens` | Auth | Multi-device FCM token registration |
| Announcements | GET/POST | `/announcements` | Auth/ADMIN | Broadcasts + push dispatch |
| Research Lab | GET/POST/PATCH/DELETE | `/research` | Scoped/ADMIN | Experiments, hypotheses, findings |
| VisionLab | GET/POST | `/visionlab/datasets`, `/models`, `/runs`, `/compare` | Scoped/ADMIN | Metadata registry |
| Reports | GET | `/reports/admin-dashboard`, `/worker-dashboard`, `/analytics`, `/export/:type`, `/audit-logs` | Role-gated | Dashboards, CSV export, audit trail |
| Files | POST/GET | `/files/upload`, `/upload-multiple`, `/download/:key`, `/status` | Auth | S3/R2 or local dev storage |

## Socket.IO Authenticated Events

Handshake requires `auth: { token: <accessToken> }`. Server auto-joins ONLY authorized rooms (`user:<selfId>`, `company:announcements`, `team:<memberTeam>`, `project:<memberProject>`, `role:admin` for admins). `subscribe:user` is explicitly blocked.

Events: `notification:new`, `task:created`, `task:assigned`, `task:updated`, `task:comment`, `task:submitted`, `task:reviewed`, `task:blocker`, `points:awarded`, `project:updated`, `announcement:new`.
