SYSTEM TESTS  -  the whole app against your REAL MySQL, in five areas

1. Create the folder  DF_ACAPL\system  and put ALL 8 files from this download in it:
     helpers.js  preload.js  accuracy.system.js  speed.system.js  security.system.js  ai.system.js  entry.system.js  README_system.txt
2. In package.json, inside "scripts", add this line (mind the comma on the line above it):
     "test:system": "node --test --test-concurrency=1 \"system/*.system.js\""
3. MySQL must be running and .env filled in (the tests use the same .env as the app). No new packages are needed.
4. Run all five (takes about 3 to 5 minutes; the lockout test alone waits 61 seconds on purpose):
     npm run test:system
   Or one area at a time:
     node --test system/accuracy.system.js
     node --test system/speed.system.js
     node --test system/security.system.js
     node --test system/ai.system.js
     node --test system/entry.system.js

HOW THEY RUN
- Each file starts its OWN copy of your server.js on a spare port (3981 to 3992). The server you normally run on port 3000 is not touched,
  so the Entry lockout test cannot lock you out.
- accuracy, speed, security and ai only READ your real database. Nothing is added, changed or deleted.
- entry builds a separate database called  <DB_NAME>_test  (for example acapl_po_test), tests add / edit / delete there, and drops it at the end.
  It refuses to run on any name that does not end in _test. If your MySQL user may not create databases, it is SKIPPED and says why;
  then ask your MySQL admin for:  GRANT ALL ON `acapl_po_test`.* TO 'youruser'@'localhost';  and  GRANT SELECT ON `acapl_po`.* TO ...

READING THE RESULT
- "pass" = good.  "fail" = a real problem (or a limit that is too strict for your PC: see LIMITS at the top of speed.system.js).
- Lines that say "# TODO" are WARNINGS about your data or a gap in the app. They never make the run fail, but read each message:
  they list real examples (unreadable amounts and dates, duplicate job codes, a race when two people add the same code ...).
- "skip" = the area could not run (for example Ollama is not installed) and the reason is printed.

NOT TESTED: the 30-minute Entry session expiry (needs a 30-minute wait); the "Browse and save" folder window; other browsers than Chromium.
