// Electron 44 lazily downloads its executable when first required.
require('electron');
require('./collect-notices.cjs');
