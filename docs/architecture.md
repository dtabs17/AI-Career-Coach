# Architecture and design decisions

The application combines a deterministic recommendation engine and learning planner with AI-assisted coaching and interview practice. The diagrams are from the original final-year project. The text explains changes made since then, including the December 2026 authentication and AI usage updates. The design rationale comes from the original final-year project dissertation (chapter 4), with current implementation details and limitations added where relevant.

## Data model

The original entity relationship diagram shows the database before the AI usage migration.

![Original entity relationship diagram](images/database-erd.png)

- `role_skills` links roles to skills and stores the required proficiency and importance. `user_skills` stores the student's proficiency and evidence separately.
- `recommendation_runs` stores the input snapshot, hash and algorithm version. `recommendation_items` stores the scores and explanations for each role in a run.
- Learning plans are saved as JSON in `progress_entries.details`. Profiles also store preferred roles and technologies as JSON rather than separate relationships.
- Interview sessions can have a null role in the schema, although the session creation API requires a role.
- The separate `ai_usage_limits` table tracks provider usage by scope and time window. It has no foreign keys to the user tables.

See the [database schema](../ai_career_coach.sql), [lookup seed](../lookup_seed.sql) and [AI usage migration](../backend/migrations/001_ai_usage_limits.sql).

## Design decisions

### 1. Keeping chat sessions separate

The chat page maintains a list of sessions, the active session ID and the messages for that session. Messages are loaded from the server when a session is selected instead of treating all conversations as one local message list. This makes stored history available after a refresh and lets students return to separate conversations.

The trade-off is an extra request when switching sessions. As requests are asynchronous, switching rapidly also requires care to avoid displaying an earlier session's response in the newly selected session. The original implementation is in [Chat.jsx](../frontend/src/pages/Chat.jsx).

### 2. Reusing recommendation runs

The backend builds a snapshot of the relevant profile, saved skills, requested result count and algorithm settings. Object keys are sorted before hashing with SHA-256, and the database enforces a unique key across the user ID, input hash and algorithm version. Identical inputs can therefore reuse stored recommendation items instead of rescoring the roles.

The original deployment measurements showed essentially identical response times for fresh and cached runs. The demonstrated benefit is avoiding duplicate run records and reusing results, not faster responses.

The snapshot does not currently include a catalogue revision. Changing role requirements can therefore leave cached runs out of date. History also joins against current role and skill data, and the run record is created before the transaction that saves its items. Catalogue updates and concurrent or interrupted generation need to account for those limitations.

Source: [recommendations route](../backend/src/routes/recommendations.js), [scoring](../backend/src/utils/scoring.js) and [snapshot hashing](../backend/src/utils/hash.js).

### 3. Generating meaningful learning tasks without AI

The planner sorts missing and partial requirements by priority and distributes them across the requested weeks. Skill-specific presets provide tasks for topics such as REST APIs, JWT, PostgreSQL and testing, with generic tasks for skills without a preset. A stable seed based on role, skill, gap status and week keeps task selection repeatable. Each item includes suggested evidence of learning and an estimated effort.

This avoids paid model calls for a workflow that can be handled with rules. The estimates are guidelines rather than measured learning times, and the tasks are not live course recommendations.

Source: [planner logic](../backend/src/utils/planner_logic.js) and the [planner route](../backend/src/routes/planner.js).

### 4. Making skills easier to find and select

Early testing identified navigation and skill selection as sources of friction. Searchable selectors, selected-value chips and category grouping were used to make long role, technology and skill lists easier to work with. Saved skills were excluded from the add-skill choices, and proficiency levels gained clearer labels.

These changes address problems identified during development, but there was no measured follow-up usability study establishing how much they improved the experience. See [Profile](../frontend/src/pages/Profile.jsx) and [My Skills](../frontend/src/pages/MySkills.jsx).

### 5. Cookie-based authentication and deployment

The development frontend and backend originally ran on separate ports, which required credentials to be included and an explicit CORS origin when making cross-origin requests. The current Vite development proxy forwards `/api` requests to Express. In production, Express serves both the built React application and API under the same origin on Render, with PostgreSQL hosted by Neon.

Keeping the production API and UI on one origin reduces cross-origin configuration. HttpOnly cookies prevent browser JavaScript from reading the JWT, but cookie-based authentication still requires attention to CSRF, session expiry and HTTPS. The current cookie and rate-limit controls are described in the [security notes](#authentication-and-security-notes).

Source: [server](../backend/src/server.js), [authentication route](../backend/src/routes/auth.js) and [Vite configuration](../frontend/vite.config.js).

### 6. Serialising chat requests without a long database transaction

Two simultaneous messages in the same session could otherwise read overlapping conversation history and generate replies out of order. The backend acquires a PostgreSQL session-level advisory lock scoped to the chat session, then saves the user message, calls OpenAI and saves the reply in separate transactions.

![Original chat message sequence diagram](images/chat-sequence.png)

The original diagram shows the main message flow. The current backend also checks the AI usage allowance before saving the message or calling OpenAI.

The provider call is outside the write transactions so the database does not keep a transaction open throughout generation. The database connection and advisory lock are still held until processing finishes, which can affect throughput when requests are slow. The lock serialises requests but does not deduplicate retries or guarantee that both messages are saved if the second transaction fails.

Source: [chat route](../backend/src/routes/chat.js) and [AI usage middleware](../backend/src/middleware/ai_usage_limits.js).

## Feature implementation

### 1. Skill-based role recommendations

Each recommendation run:

- reads the user's saved skills
- reads profile preferences such as preferred roles and preferred technologies
- compares the user's skills against every seeded role
- calculates an importance-weighted competency score
- applies a bounded preference bonus
- stores the run and item breakdown in the database
- returns multiple ranked views of the results

The current recommendation views are:

- **Best fit**: ranked by competency score, with preference-adjusted score breaking ties
- **Best fit + preferences**: ranked by competency score plus preference bonus
- **Preferred roles**: preferred roles ranked by how close the user currently is

Each recommended role includes an explanation showing:

- matched skills
- partial matches
- missing skills
- total required skills
- preference overlap information

#### Scoring

For each required skill in a role:

- the user's proficiency level is compared against the required level
- the result is capped so over-qualification does not earn extra points
- the score contribution is weighted by skill importance

This produces a weighted competency percentage from 0 to 100.

Preference bonuses are then added on top:

- preferred role match bonus: up to **+6**
- preferred technology overlap bonus: up to **+4**
- combined bonus cap: **+10**



### 2. Gap analysis and learning planner

The planner works in two steps:

1. **Gap analysis** compares the selected role's required skills against the user's saved skills and classifies each requirement as matched, partial, or missing.
2. **Plan generation** builds a multi-week learning plan focused only on missing and partial skills.

Each plan includes:

- role title
- gap summary
- week-by-week plan items
- estimated effort per item
- suggested tasks
- suggested evidence the student could collect
- saved plan history

Plans are stored in the database and can be reopened or deleted later.

### 3. Mock interviews

A user can:

- select a role
- choose **technical**, **behavioural**, or **mixed** mode
- choose between 3 and 10 questions
- answer each question in sequence
- receive AI-generated feedback and a rating for each answer
- review the full transcript after completion

Completed sessions store:

- the role
- the mode
- the total question count
- each interview turn
- the user's answers
- AI ratings
- AI feedback
- final average score

Questions can be read aloud using ElevenLabs, with browser speech synthesis as a fallback.

## Authentication and security notes

- passwords are hashed with `bcryptjs`
- JWTs are stored in HttpOnly cookies instead of local storage
- cookies use `SameSite=Lax`
- cookies are marked `Secure` in production
- protected routes use authentication middleware
- several routes enforce ownership checks so users can only access their own data
- the frontend always sends authenticated requests with `credentials: "include"`

HttpOnly cookies prevent browser JavaScript from reading the token. The app does not currently use a separate CSRF token.

New passwords must contain at least 15 characters and fit within bcrypt's 72-byte UTF-8 limit. Existing accounts can still sign in with their original credentials. Registration checks email format but does not verify ownership of the email address.

Authentication requests are limited as follows:

| Action | Limit |
| --- | --- |
| Registration | 10 requests per client IP per hour |
| Login | 30 requests per client IP per 15 minutes |
| Login by email | 15 unsuccessful attempts per email per 15 minutes |

These are in-memory limits for a single server instance. They reset when the server restarts and are not shared across instances. An account may be temporarily throttled even when the correct password is supplied. Responses exceeding a limit return HTTP 429 with a retry interval. In production, the IP limits depend on Express identifying the client correctly through the hosting proxy. Verify the configured proxy trust against the deployment before relying on these limits.

The server also sends headers to prevent MIME type sniffing, framing and object embedding, restrict the document base URL and avoid sending referrer information. The Content Security Policy is limited to these directives; it is not a comprehensive script or resource policy.

## AI usage limits

AI usage is limited per account and across the application:

| Provider | Per account per minute | Per account per day | Application per day | Application per month |
| --- | ---: | ---: | ---: | ---: |
| OpenAI | 5 calls | 50 calls | 150 calls | 1,000 calls |
| ElevenLabs | 3 requests | 20 requests | 30 requests | 10,000 text characters |

OpenAI chat and interviews share the same allowance. An interview answer uses two calls if another question is required, or one for the final answer. ElevenLabs voice-list requests count as one request and one character against the monthly allowance. Speech input is limited to 1,500 characters per request. Chat context and model output are capped, provider calls time out after 30 seconds, and OpenAI automatic retries are disabled.

The counters are stored in PostgreSQL and reset on fixed UTC minute, day and month boundaries. Requests are reserved before provider calls, including calls that later fail, because failed calls may still be billable. When a limit is reached, the API returns HTTP 429; interview narration can fall back to browser speech synthesis. If the quota database is unavailable, the application does not send the paid request.

These defaults limit usage rather than guarantee a monetary ceiling. Review provider pricing, set an ElevenLabs API key credit quota, and configure OpenAI billing alerts and an enforced spending limit separately, where available.
