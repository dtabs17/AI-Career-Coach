# Project validation

The original final-year project was awarded 81%. Its dissertation (chapter 5) documented automated tests, functional checks, user acceptance testing and live API timings. This page preserves the engineering evidence without including participant responses or personal research data.

## Automated tests

The final dissertation run reported 113 passing Jest tests across three suites: recommendation scoring and snapshot hashing, planner logic, and OpenAI response utilities.

The tests were designed to check expected values, bounds, deterministic output and malformed AI responses rather than simply exercising code paths. The current [backend test directory](../backend/src/__tests__) includes additional security and quota tests. See the [README](../README.md#development-checks) for current test commands and database requirements.

## Functional requirements and test cases

The dissertation reported 45 passing functional cases, mapped to 15 requirements. One of those cases (ROB-02) relied on unit tests and code inspection rather than an independent API test. The cases below retain the original identifiers and expected behaviour, with the password requirement updated for the current authentication policy. The original results are historical; this is not a new test run or proof that every case still passes.

| Requirement | Original checks |
| --- | --- |
| FR-01: Register and sign in | AUTH-01 to AUTH-05 |
| FR-02: Cookie-based authentication | AUTH-06 to AUTH-08 |
| FR-03: Create and update a profile | PROF-01 to PROF-03 |
| FR-04: Add, update and remove skills | SKL-01 to SKL-04 |
| FR-05: Rank careers using saved skills | REC-01 to REC-04 |
| FR-06: Reuse identical recommendation inputs | REC-03, REC-04 |
| FR-07: Review recommendation history | REC-05, REC-06 |
| FR-08: Analyse skill gaps | PLN-01 to PLN-03 |
| FR-09: Generate a deterministic learning plan | PLN-04, PLN-05, PLN-07, PLN-08 and planner unit tests |
| FR-10: Save, list and delete plans | PLN-04, PLN-09, PLN-10 |
| FR-11: Conduct multi-turn coaching conversations | CHT-01 to CHT-05 |
| FR-12: Isolate chat sessions by user | CHT-06 |
| FR-13: Complete role-specific mock interviews | INT-01 to INT-06 |
| FR-14: Handle AI provider failures and malformed output | ROB-01, ROB-02 and OpenAI utility tests |
| FR-15: Support the intended users' workflow | User acceptance testing |

PLN-06 additionally checks planner access control.

### Regression reference

Use a disposable local database with the schema, lookup seed and migrations applied. Use synthetic accounts, preserve cookies between authenticated requests, and choose existing role and skill IDs from the local seed. All paths below are relative to `/api`. Provider-backed cases require working test credentials and available quota or controlled provider substitutes. Do not run failure simulations against production.

#### Authentication

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| AUTH-01 | POST /auth/register with a new email and valid password (at least 15 characters, at most 72 UTF-8 bytes) | 201; user created and HttpOnly cookie set |
| AUTH-02 | Register again with the same email | 409; no duplicate account |
| AUTH-03 | Register without a password | 400 |
| AUTH-04 | POST /auth/login with correct credentials | 200; user returned and HttpOnly cookie set |
| AUTH-05 | Login with an incorrect password or unknown email | 401 with the same generic error for both |
| AUTH-06 | GET /auth/me without a cookie | 401 |
| AUTH-07 | POST /auth/logout with a valid cookie | 200; cookie cleared |
| AUTH-08 | GET /auth/me with a valid cookie | 200; account and name fields returned |

#### Profile and skills

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| PROF-01 | GET /profile before saving a profile | 200; null body |
| PROF-02 | PUT /profile with name, year, course and role and technology preferences | 200; profile saved and returned |
| PROF-03 | PUT /profile again with changed preferences | 200; existing profile updated |
| SKL-01 | GET /skills without authentication | 200; skill list returned |
| SKL-02 | POST /user-skills with a skill ID and proficiency, then repeat with a changed proficiency | 201; one saved skill with updated proficiency |
| SKL-03 | POST /user-skills without proficiency | 400 |
| SKL-04 | DELETE /user-skills/:skillId for a saved skill | 200; skill absent from subsequent list |

#### Recommendations

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| REC-01 | POST /recommendations/run with no saved skills | 400; prompt to add skills |
| REC-02 | Run recommendations with skills and no matching previous run | 200; cached false, three ranking views and bounded scores |
| REC-03 | Repeat with identical skills and profile | 200; cached true, same stored results |
| REC-04 | Add a preferred role and run again | 200; cached false, new run with updated preference scoring |
| REC-05 | GET /recommendations/runs after creating runs | 200; history newest first, up to 25 entries |
| REC-06 | GET /recommendations/runs/:runId using an owned run | 200; run metadata and items ranked by final score |

#### Learning planner

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| PLN-01 | GET /planner/gap/:roleId for an existing role | 200; matched, partial or missing status for each requirement |
| PLN-02 | GET /planner/gap/0 | 400 |
| PLN-03 | GET gap analysis for a positive numeric ID absent from the catalogue | 404 |
| PLN-04 | POST /planner/plan with a role ID and four weeks | 200; four week entries and saved entry ID |
| PLN-05 | POST /planner/plan without role ID | 400 |
| PLN-06 | GET /planner/gap/:roleId without a cookie | 401 |
| PLN-07 | Generate twice with unchanged role, weeks and skills | Identical week data and tasks, excluding saved record metadata |
| PLN-08 | Generate for a user with no saved skills | 200; all gaps missing, scheduled items estimated at three hours |
| PLN-09 | GET /planner/plans with saved plans | 200; plans newest first with role and duration |
| PLN-10 | DELETE /planner/plans/:id for an owned plan | 200; plan absent from subsequent list |

#### Coaching chat

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| CHT-01 | POST /chat/sessions without a title | 201; default title New Chat |
| CHT-02 | POST /chat/sessions/:sessionId/messages with non-empty content | 201; user and assistant messages returned and persisted |
| CHT-03 | Send the first message in a session with the default title | Title derived from message, no more than 60 characters |
| CHT-04 | Send empty content | 400 |
| CHT-05 | Send 4,001 characters | 400 |
| CHT-06 | Send a message to another account's session | 403; no message or provider call |

#### Mock interviews

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| INT-01 | POST /interviews/sessions with valid role, mixed mode and five questions | 201; in-progress session and first question persisted |
| INT-02 | Start a session without role ID | 400 |
| INT-03 | Start a session with mode random | 400 |
| INT-04 | POST /interviews/sessions/:id/answer with a non-empty answer before the last turn | 200; rating, feedback and next question |
| INT-05 | Answer again after session completion | 400 |
| INT-06 | Submit the final answer in a five-question session | 200; completion flag, completed status and average rating persisted |

#### Provider failures

| ID | Request and setup | Expected outcome |
| --- | --- | --- |
| ROB-01 | Send a chat message with an unavailable OpenAI provider after quota reservation | 201; fallback assistant message persisted instead of a crash |
| ROB-02 | Exercise the evaluation parser with malformed JSON, truncated output and out-of-range ratings | Historical behaviour: default rating 3, ratings clamped to 1–5 |

ROB-02 documents the original parser contract, not an endorsement of assigning a score to an unevaluated answer. A malformed provider response should ultimately be distinguishable from genuine interview feedback. Quota rejection is a separate path from provider failure and is covered by the newer quota tests.

## User acceptance testing

Five IT students used the deployed application and answered the same seven written questions. The study focused on identifying usability problems, not establishing statistically representative results.

| Ease-of-use rating | Participants |
| --- | ---: |
| 3/5 | 2 |
| 4/5 | 3 |
| Mean | 3.6/5 |

The main concern was finding the right starting point and understanding the workflow. Recommendations generally appeared plausible to participants and were easier to trust once they examined the skill breakdown. Chat was considered useful but had presentation and continuity problems. Participants who used the interview feature found its questions relevant and its feedback useful.

| Problem identified | Changes reported after UAT |
| --- | --- |
| Unclear first-use workflow and hidden profile page | Welcome guidance, clearer home-page checklist and a dedicated Profile navigation item |
| Skill selection and rating confusion | Excluded already-saved skills, explained proficiency levels, grouped skills by category and stabilised the scrollbar |
| Unclear sidebar status and library filters | Redesigned progress snapshot and labelled filter controls |
| Chat formatting and interrupted responses | Markdown rendering and a warning before accidental refresh or tab closure during generation |
| Confusing saved-plan numbering | Numbered plans according to the visible list |

The dissertation reports targeted regression testing of the accepted fixes before redeployment. Other suggestions, such as a privileged AI cost dashboard and email ownership verification, were left out of the prototype. The later backend usage limits are not an admin dashboard.

The formal UAT covered an earlier build, before the final Material UI, PWA and interview playback updates. No repeated study measured the effect of those changes. The 3.6/5 average should not be presented as a rating of the current application.

## Historical API timings

Chrome DevTools was used to record time to first byte (TTFB) for three trials per operation on the original live Render deployment. Values are in milliseconds; means are rounded to the nearest millisecond.

| Operation | Trial 1 | Trial 2 | Trial 3 | Mean |
| --- | ---: | ---: | ---: | ---: |
| Recommendation run, fresh | 589 | 591 | 588 | 589 |
| Recommendation run, cached | 590 | 592 | 589 | 590 |
| Send chat message | 2,770 | 1,120 | 8,520 | 4,137 |
| Start interview | 2,270 | 2,820 | 5,690 | 3,593 |
| Submit interview answer | 5,790 | 6,720 | 4,900 | 5,803 |
| Dashboard, slowest API call | 622 | 633 | 614 | 623 |

Database-backed requests were close to 600 ms in the recorded trials, whereas AI-backed requests varied considerably. Fresh and cached recommendations were effectively identical in this sample, so the results do not demonstrate a latency improvement from caching. Interview answer submission was the slowest operation on average; non-final answers can require both evaluation and generation of the next question.

Three trials are too few to establish throughput, tail latency, scaling behaviour or a reliable performance baseline. The timings predate the current usage and authentication controls and have not been repeated for this version.
