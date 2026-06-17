"use strict";
const { createRequire } = require('module');
const path = require('path');

const prPkg = path.dirname(require.resolve('patchright-core/package.json'));
const pr = createRequire(path.join(prPkg, '_internal'));

module.exports = {
  serverRegistry: pr('./lib/serverRegistry'),
  serverNetwork: pr('./lib/server/utils/network'),
  serverFileUtils: pr('./lib/server/utils/fileUtils'),
  serverProcessLauncher: pr('./lib/server/utils/processLauncher'),
  serverDisposable: pr('./lib/server/utils/disposable'),
  serverEventsHelper: pr('./lib/server/utils/eventsHelper'),
  clientConnect: pr('./lib/client/connect'),
  strUtils: pr('./lib/utils/isomorphic/stringUtils'),
  manualPromise: pr('./lib/utils/isomorphic/manualPromise'),
  imageUtils: pr('./lib/utils/isomorphic/imageUtils'),
  locatorGenerators: pr('./lib/utils/isomorphic/locatorGenerators'),
  locatorParser: pr('./lib/utils/isomorphic/locatorParser'),
};
