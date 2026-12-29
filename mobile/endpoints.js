// Shared by Expo config evaluation and the bundled app. Restrict this release channel to the approved host family.
function validateEndpoints(api, socket) {
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(socket) || api !== socket + '/api/v1') {
    throw new Error('Release requires matching public HTTPS Render endpoints');
  }
}
module.exports = { validateEndpoints };
