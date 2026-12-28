'use strict';
// The synthetic demo book for README screenshots and the tests: ../samplebook.js, every name, policy and number made up.
// Usage: node docs/demo-data.js > /tmp/demo.json   (or require() it)
module.exports = require('../samplebook.js');
if (require.main === module) process.stdout.write(JSON.stringify(module.exports.summary()));
