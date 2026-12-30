// Intended account and Worker only. This constant does not configure a live URL.
const workerOrigin = 'https://welldropp-workos.varunvj151.workers.dev';
// Pin only after ownership, TLS and hosted acceptance. Never select via user input.
const fixedOrigin = 'https://welldropp-workos.onrender.com';
const releaseOrigin = fixedOrigin || workerOrigin;
function validateEndpoints(api, socket) {
  if (!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(releaseOrigin) ||
      socket !== releaseOrigin || api !== releaseOrigin + '/api/v1') {
    throw new Error('Release requires matching WorkOS endpoints');
  }
}
module.exports = { validateEndpoints, workerOrigin, fixedOrigin, releaseOrigin };
