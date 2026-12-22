'use strict';
// `http` for tests that call a server running in the same process: every request gets its own connection.
//
// Node keeps finished connections and uses them again, and a server drops one that sat idle for 5 seconds. When a test
// keeps the process busy past that (PDFs, password hashing, a PC rendering video at the same time), the next request
// goes out on a connection the server is closing in that very moment and dies with "read ECONNRESET". That was the
// false alarm in hardening.test.js on Dec 22 2026: no check had failed.
// Use it instead of require('http') in any test that makes requests. The same file in Roost and HiStak.
const http = require('http');
http.globalAgent = new http.Agent({ keepAlive: false });
module.exports = http;
