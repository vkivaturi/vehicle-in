const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// `sarvamai` statically imports Node-only `ws` (unused in React Native, which uses global WebSocket)
// and `child_process` (in its optional Node ffplay helper). Stub them out for React Native bundles.
const NODE_ONLY_MODULES = new Set(['ws', 'child_process']);

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== 'web' && NODE_ONLY_MODULES.has(moduleName)) {
    return { type: 'empty' };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
