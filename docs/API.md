# WellDropp WorkOS — REST API & Socket.IO Reference

See [permission matrix and complete inventory](SECURITY_TEST_REPORT.md#route-inventory). REST paths are under the configured API prefix. Public GET /live reports the process and GET /health reports readiness. A disconnected database rejects API access with 503. The public login and refresh endpoints accept credentials in the body. Use the access token in the Authorization bearer header on protected requests. Refresh once per session at a time. Replaying a consumed refresh token can revoke all sessions.

### Evidence and review

1. Send authenticated multipart data to POST /files/upload using file or /files/upload-multiple using files. Up to five files per batch. Preserve the returned relative URL, original name, media type and byte size. An unlinked object is private to its owner.
2. Send the returned reference in the attachments array for a task comment or submission. Only the uploader can bind it. Metadata is resolved on the server. Evidence links are separate inert HTTPS references.
3. Use a stable idempotencyKey for POST /tasks/:id/submit. Exact replay returns the existing result. Conflicting reuse and a second pending review return 409. Supply submissionId at POST /tasks/:id/review to reject stale reviews. A new attempt after rejection needs a new key.
4. Download only through GET /files/download/:id at the API origin. The successful response is binary with attachment disposition. Reject redirects. Access follows the linked task. Old URL and raw key formats need reconciliation.

### Realtime

Socket.IO runs at the service origin. Send the current access token in handshake auth. Dynamic project and team subscriptions accept a single identifier and optional acknowledgement. Personal rooms are server-managed. Treat events as hints and reload through the authorized API after reconnect. Logout and deactivation disconnect sessions. A server disconnect during expiry needs fresh credentials. See backend/src/realtime/socket.ts and mobile/src/services/socket.ts for the event contract.

Examples of application events include notification:new, task:created, task:assigned, task:updated, task:comment, task:submitted, task:reviewed, task:blocker, points:awarded, project:updated and announcement:new. The server rejects subscribe:user. Project and team subscriptions require access to the requested resource.
