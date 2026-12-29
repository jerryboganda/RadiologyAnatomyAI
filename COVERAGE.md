# Strata: what works, what is untested and what is left

Written on 29 December 2026. Every number here was measured; what was not tested is said to be so.

| Version | Start | Address | Data |
|---|---|---|---|
| Public site | `deploy/release.sh <commit>` on the server | https://atlas.polytronx.com | PostgreSQL 17 on the server. An invitation code is needed and search engines are kept out until the owner opens it |
| Staging | the same script, first | only through a tunnel | A database of its own |
| Real app on this PC | `npm run live` | http://127.0.0.1:5190/ | PostgreSQL in `server/.data` |
| Approved prototype | `npm start` | http://127.0.0.1:5181/ | Made-up people and records in this browser only |

The first administrator signs up, then `docker exec strata-web strata-server role their@address admin` on the server. Everybody else can be invited from Admin.

## For a radiology learner

| Part | What works |
|---|---|
| First page and plan | At sign-up: student, trainee by year, consultant or teacher, the exam and its date, subspecialties. A student, a trainee and a consultant get clearly different first pages, plans and search results |
| Reading cases | 113 cases: 64 X-ray, 16 ultrasound, 14 CT, 8 MRI, 6 mammography, 2 nuclear medicine, 2 fluoroscopy, 1 PET-CT; 30 of them are normal studies. Look, mark, describe, choose the diagnosis and the next step, compare with the expected answer. Misses come back as cards. A visitor can start without an account when the site is open, and keeps the work after signing up |
| Viewer | X-ray, CT, MRI, ultrasound, mammography, fluoroscopy, nuclear medicine and PET-CT pictures, single or as a stack: window by dragging, presets, value under the pointer (in HU on a CT series; a CT saved as a picture has shades of grey and says so), length, angle, area, cine, linked planes, thick slabs (MIP, MinIP, mean), two studies side by side, key pictures, keyboard, two fingers |
| Practice exams | Anatomy spotting (126 pictures), normal or abnormal, rapid reporting, single best answer, short cases, long cases, spoken exam, daily five minutes. The server picks, keeps the time and marks; answers cannot be read early or changed late. Results by subspecialty, kind of picture and finding, sensitivity and specificity, time, confidence |
| Reading guides | 66 pages: search orders, differential diagnoses, normal values, report templates, scoring systems in our own words, physics and safety |
| Teachers | Classes, codes, set work of every kind including cases and exams, results, weak points of the class |
| Study record | A list of what was done, to print or save. It is not called accredited |

The formats of FRCR, EDiR and ABR were read on their official pages on 29 December 2026. Strata says "in the style of" and has no link with any exam board.

## Who checked the content

No radiologist has checked anything yet. The owner decided on 29 December that a second AI model reads everything before it is published. Each item says "Reviewed by AI, not by a radiologist", with the day. A radiologist can sign an item later, and then their name stands there instead.

- Read by the second AI: 113 cases, 126 anatomy pictures of the exams, 66 guides, 123 texts and 21 lessons. Not read by it: the landmarks on 13 dissection plates, which AI placed, and the outlines on the scans, which come from the source studies. Both say "not checked yet" on the screen.
- A check holds only for the exact words that were read: one changed letter removes it (`tests/checks.test.ts`, and the server for cases).
- Unchecked cases stay out of exams, scores and learning paths. This is tested on the server.
- Every picture has its author, address and licence, shown after the answer and on Credits. Without them the server does not show it.
- Two reviewers who change the same item: the second is told, and both versions are kept.

## Behind the screens

| Part | State |
|---|---|
| Server | Rust (axum), PostgreSQL 17, eight database changes that only ever add. It checks every input and permission itself |
| Writing cases | In the browser: upload DICOM or pictures, crop, window, mark, write, preview, send for review, publish. Uploads are recognised by their content; the originals stay closed |
| Releases | One image per passed run. The script saves the database, starts, waits, tests, and goes back by itself if anything fails |
| Backups | Every night, 7 days, on the server. A restore of both databases was done and compared, table by table. The copy to another place does not arrive: the owner's storage there is full |
| Watching | Health check, count of failed answers and of pages that stopped, shown to administrators without names. The server's watcher asks two addresses all the time and writes to the owner after five minutes without a good answer |
| Known weaknesses in packages | `audit` runs weekly and with every change of a package list |
| Reporting a mistake | On every page; answers reach the person inside Strata |
| Email | Not connected, by the owner's wish for now. Invitations and new passwords are links that an administrator passes on |

## Measured

| What | Result |
|---|---|
| Load, staging, 1,000 people at the same time | 95 of 100 answers under 172 ms, 218 requests a second, none failed |
| Smoothness on this PC (AMD FirePro W2100, 1440 x 900, `tests/pace.mjs`), 95 of 100 frames | 3D body 7.8 ms, scan slices 4.9 ms, three planes 6.0 ms, X-ray 0.9 ms, long lists 2.5 ms or less. 120 frames a second need 8.3 ms. The longest single frame was 75 ms, when a view had just opened |
| The same with a fine screen (2880 x 1800 points drawn, 75 Hz) | 3D body 56 frames a second, everything else the full 75 |
| The same with a processor four times slower | 3D body, X-ray and lists 9.1 ms or less, scan slices 34 ms |
| Measuring tools | A known length, angle and area come out right, with values in Hounsfield units |

## Tests

`check` on GitHub runs the engine, unit, server and browser tests (19 parts against the real server) for every push, and the Windows app on `main`. The same browser parts run against staging before a release, and the harmless ones against the public address after it.

Other browsers: every part except the two that need a new server also passed in Firefox and in WebKit, the engine of Safari, and `check` runs the most used parts in Edge and WebKit. 57 screens were opened at phone (390 x 844) and tablet (820 x 1180) size without anything too wide or broken. An automatic check of access (axe, WCAG 2.2 A and AA) on 32 screens in dark and light found two faults; both are corrected.

On a slow line (1.6 Mbit/s, 150 ms, nothing stored yet) the first page was there after 2.9 s, the list of cases after 2.1 s and a chest X-ray ready to read after 7.5 s. Signing up, making the plan, opening a case and answering it were done with the keyboard alone.

## Windows and Mac apps

`desktop/` is a Tauri 2 app. GitHub builds the Windows app and tries it on every push to `main`. The Mac app is built on request (`[mac]` in the message of a commit): GitHub takes it out of its installer, starts it, and its window has to open with the first page. Nobody has tried it by hand. Neither is signed, and there is no automatic update.

## Not connected

| Part | Waits for |
|---|---|
| AI assessment of own scans, live tutor, voice | The owner's choice of model and monthly limit. Own scans are switched off everywhere |
| Payments | The owner's choice. Nobody can be charged; an administrator can switch Pro on |
| Email | The owner's choice of a service |
| Signed desktop apps, Android and iOS | The owner's choice, after the web launch |

## Not tested

- Real phones and tablets, Safari itself (its engine was tested), screen readers with a person.
- A screen of 120 Hz. The time per frame says it is possible; it has not been seen.
- A radiologist reading the content.

## Known limits

- Firefox stood still on GitHub's Linux machines, which have no graphics card. Chrome, Edge and WebKit work there. On Windows, Firefox passes every part with a graphics card, and without one it draws about 25 frames a second.
- The files of the three Pro scans can be fetched by anybody who knows their address, and lie in the public repository. Sell cases, exams and tools instead.
- Email addresses are not verified until email is connected.
- Results of anatomy quizzes are marked in the browser. Exams and cases are marked on the server.
- Written entries exist for 142 of 1,811 structures, landmarks for 13 of 24 plates. The body model is male.
- Some networks cut the first contact with Cloudflare; seen on one connection, cause not proven.

## Settle before the site is open to all

| Item | Issue |
|---|---|
| Terms, privacy and the education-only notice | Drafts. A lawyer has to read them |
| Bassett dissection photographs | Stanford's page says CC BY-SA 4.0, older data on the same site said non-commercial. Ask for written confirmation before anything is sold |
| Z-Anatomy | CC BY-SA 4.0 per its author, with commercial terms in a separate document |
| Name "Strata" | No trademark search done |
| Reading users' own scans | May count as a medical device in some countries |
