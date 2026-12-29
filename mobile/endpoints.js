// Intended account and Worker only. This constant does not configure a live URL.
const workerOrigin = 'https://welldropp-workos-api.varunvj151.workers.dev';
function validateEndpoints(api, socket) {
  if (socket !== workerOrigin || api !== workerOrigin + '/api/v1') {
    throw new Error('Release requires matching WorkOS Worker endpoints');
  }
}
module.exports = { validateEndpoints, workerOrigin };
