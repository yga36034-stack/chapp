const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../../packages')];
// Ortak paketlerin bağımlılıkları mobilin node_modules'undan çözülsün (tek React kopyası).
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
config.resolver.extraNodeModules = { 'socket.io-client': path.resolve(__dirname, 'node_modules/socket.io-client') };
module.exports = config;
