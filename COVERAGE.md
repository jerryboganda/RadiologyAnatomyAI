# Strata: what works, what is simulated, what is untested and what is left

Two versions run side by side on this PC.

| Version | Start | Address | Data |
|---|---|---|---|
| Real app | `npm run live` | http://127.0.0.1:5190/ | Accounts and work in PostgreSQL, folder `server/.data` |
| Approved prototype | `npm start` | http://127.0.0.1:5181/ | Made-up people and records in this browser only |

The first administrator: sign up in the real app, then run `node server/dev.mjs role your@address admin`.
Everybody else can be invited from Admin → Users. `node server/dev.mjs stop` stops the database.

## Connected to the real server

| Journey | What is real |
|---|---|
| 1. Accounts and own work | Sign up, sign in, password, address, reset, delete; setup, plan, cards, quizzes, notes, views, cases, lessons, settings, tutor conversation; visitors keep their work in the browser until they make an account |
| 2. Classes | Classes, invitations, class codes, assignments, results, reminders, notices, undo |
| 3. Review and publishing | The whole library as a queue (24 plates, 123 texts, and any scan outline from the scan itself), drafts, comments, decisions, undo. Learners get only what is published |
| 4. Administration | People, roles, plans given by hand, suspension, invitation links, hidden scans, audit log |

The server is Rust (axum) with PostgreSQL 17. It checks every change and every permission itself; the screens only make it comfortable.
A production build cannot contain the made-up data: the build stops if that code would ship.

## Added to the approved screens

- Profile → Classes, where a learner types a class code, answers invitations and leaves a class. The prototype had no place for it.
- Reviewers can edit any field of a text, and reach a review from the structure, plate or scan (staff only).
- In the real app, parts that were acted out say so or are gone: country column, "Rebuild search", refunds, card form, voice mode, offline downloads.

## Rust 3D engine

All 3D drawing (body, scans, blocks) now runs in Rust, folder `engine/`, compiled to WebAssembly with WebGL2. `npm run build` and `npm run dev` build it when it changed. `tools/lod.mjs` makes the lighter copies of each structure that are used when it is small on screen.

Old and new engine on this PC (AMD FirePro W2100, 1440 x 900), milliseconds; 120 fps needs 8.3 or less:

| Work | Old | New |
|---|---|---|
| Body: skin / opening view / deep layers | 15.4 / 14.4 / 11.8 | 9.0 / 8.3 / 7.5 |
| Body: bones / X-ray look | 9.5 / 21.2 | 6.3 / 9.5 |
| Body: shoulder close-up / liver / hand | 19.8 / 10.4 / 11.2 | 16.5 / 10.2 / 9.8 |
| Scan: choosing a structure (abdomen / brain) | 12.3 / 46.4 | 2.0 / 1.7 |
| Scan: names on a slice (abdomen / brain) | 3.7 / 15 | 0.3 / 0.5 |
| Blocks: peeling a layer | 130 | 38 |

Same pictures: scans identical pixel for pixel, blocks within rounding, body at most 0.2% of pixels clearly different (thin edges). Same structure under the pointer in 1,080 of 1,080 test points.
The first scan still waits up to about 0.9 s while the graphics card prepares its programs; this now starts while the scan downloads.

## Windows and Mac apps

`desktop/` is a Tauri 2 app. It holds the web app, models and scans itself, passes `/api` on to the server, and keeps the sign-in key out of the page in one file of the user. The server address is fixed when the app is built (`STRATA_SERVER`, https only). `desktop/door` is the part that reads files and talks to the server: 5 of 5 tests passed. **The app itself has never been compiled or opened.** `.github/workflows/check.yml` builds it and tries it, and runs every other check, once the project has a GitHub repository. There is no code signing and no automatic update yet.

## Still not connected

| Part | State |
|---|---|
| Tutor and voice | The tutor gives scripted answers. Voice exists only in the prototype. Provider not chosen yet |
| Payments | No provider chosen. Nobody can be charged; an administrator can switch Pro on |
| Email | No service connected. Invitations are links to pass on. Reset messages are written to `server/.data/mail` |
| Own scans | Switched off everywhere. Decided on 29 December: it becomes an AI assessment, where a vision model reads the pictures under strict written instructions. Not built; the model and its key are not chosen yet |
| Windows and Mac apps | Written in `desktop/`, not compiled yet. See below |
| iOS and Android apps | Not started |

## Checked on 28 December 2026

| Check | Result |
|---|---|
| Server tests against a real database: permissions, wrong input, two people at once, undo, deletion | 26 of 26 |
| Unit tests | 57 of 57 |
| Real app in Chrome against the real server, 12 parts including every page of every role | 71 of 71 |
| Staff pages at phone size | 15 of 15 open cleanly |
| Prototype compared with the 50 approved pictures | 45 the same; 5 differ by a random question, clock times, load timing, and the Classes section |

Run them: `npm test`, `npm run test:server`, and `npm run build`, `node server/dev.mjs try`, `node tests/live.mjs`.

After the engine change, 29 December 2026:

| Check | Result |
|---|---|
| Engine tests / unit tests / type check / web build | 14 of 14 / 57 of 57 / clean / built |
| Prototype compared with the 50 approved pictures | 40 the same; 10 differ by a random question, clock times, load timing, and the removed upload |
| Real app as a visitor in Chrome: body, scan, blocks, recovery after a graphics reset | Opens cleanly |
| Frame pacing at 60 Hz | Orbit, scan and page scrolling: no late frames. Peel: 2 of 144 late, the worst 317 ms. Changing pages: 8 of 160 late, the worst 234 ms |
| Real app, 12 parts in a browser | **Not passed yet.** The test server ran out of memory on this PC, so 11 parts stopped. It has to run again on GitHub |
| Server tests | Not run again; the server code did not change |

From the prototype phase: 60 fps on a 60 Hz screen for atlas, scans and scrolling (the peel drops 4 to 7 of about 155 frames), and 1,627 texts with enough contrast.

## Not tested

- 120 fps. This screen is 60 Hz, so the goal is unproven. The opening view needs 8.3 ms on this old card, right at the limit; close-ups need more and drop resolution while moving.
- The Windows and Mac apps.
- Safari, Firefox, real phones and tablets, screen readers.
- Many people at once, a public address, backups and recovery. The server has only run on this PC.

## Known limits

- Texts, landmarks, lessons, cases and tutor answers were written by AI. They need review by a doctor before anyone studies from them; the review queue is where that happens. Learners can already see them.
- Lessons and cases are not in the review queue yet.
- Email addresses are not verified, because no email can be sent.
- Answers are marked in the browser, so class results are practice and not exam-proof.
- Two reviewers editing the same item at the same time: the last save wins. Decisions are protected.
- The files of the Pro scans can be fetched by anybody who knows their address. This has to close before Pro is sold.
- Written entries exist for 142 of 1,811 structures; landmarks for 13 of 24 plates. The body model is male.
- `npm audit`: 0 issues in what ships; 3 high in a build tool only, with no fix through npm yet.

## Settle before launch

| Item | Issue |
|---|---|
| Bassett dissection photographs | Stanford's page says CC BY-SA 4.0, its sitemap data says CC BY-NC-SA 3.0. Get written confirmation before commercial use |
| Z-Anatomy 3D model | CC BY-SA 4.0, with commercial terms in a separate document. Confirm |
| Open3DModel | CC BY-SA. Share-alike applies to changed models |
| Medical Segmentation Decathlon scans | CC BY-SA 4.0 per the AWS registry, not stated on the project page |
| Brain template (MNI152, TemplateFlow, MASSP20) | Notices still to check |
| TotalSegmentator, SPIDER | CC BY 4.0, credit given |
| Name "Strata" | No trademark or domain search done |
| Reading users' own scans | May count as a medical device in some countries. Needs legal advice |

## Next

1. Live tutor and voice, payments and email, once each provider is chosen.
2. Build and try the Windows and Mac apps, then the AI assessment of own scans, then iOS and Android.
3. Monitoring, backups, security and privacy review, then deployment. Deployment and any migration that removes data need separate approval.
