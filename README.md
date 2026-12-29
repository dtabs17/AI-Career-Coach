# AI Career Coach

AI Career Coach helps IT students figure out which entry-level roles suit their skills, what they need to learn and how to prepare for interviews. I built the full-stack application as my final-year project, for which I received **81%**.

[Try the app](https://aicareercoach.dev)

## Features

- **Profile and skills:** add your skills, rate your ability from 1 to 5 and include evidence of what you can do. You can also save your career interests and preferences.
- **Career recommendations:** find roles that suit your skills and see where you meet or fall short of the requirements.
- **Learning planner:** build a multi-week learning plan based on the skills you need for a particular role.
- **AI career coach:** ask questions about your career using your profile and skills as context.
- **Mock interviews:** practise technical and behavioural questions, listen to questions aloud and get feedback on your answers.
- **Skills library:** explore skills and the roles that require them without signing in.

Your recommendations, learning plans, chats and interviews are saved so you can return to them later.

## How recommendations work

I wanted students to see why a role was recommended and what they could do to improve their match. Instead of asking AI to rank roles, I built a scoring system that compares a student's skills with the requirements of each role. Skills that are more important to a role carry more weight, while the student's preferred roles and technologies can also affect the ranking.

The learning planner uses the same skill requirements to identify what the student needs to work on. OpenAI is used for career coaching and interview practice, where conversation and written feedback are useful.

## Project evaluation

As part of my final-year project, I recorded 113 passing unit tests and 45 passing functional checks. Five IT students tried an earlier version of the app and gave it an average ease-of-use rating of 3.6/5. I used their feedback to improve navigation, skill selection and the chat experience.

The [validation report](docs/validation.md) covers the original tests, user feedback and response-time measurements. These results are from the final-year project and have not been repeated for the current version.

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | React, Vite, React Router, Material UI, Recharts, vite-plugin-pwa |
| Backend | Node.js, Express, PostgreSQL (`pg`), JWT, bcrypt |
| AI and speech | OpenAI API, ElevenLabs API |
| Testing | Jest |
| Hosting | Render, Neon |

## Architecture

The React frontend and Express API run on Render, with PostgreSQL hosted on Neon. Express serves the frontend and API from the same domain, which simplifies cookie-based authentication.

![Original system architecture diagram showing the browser, Express API, PostgreSQL and external services](docs/images/system-architecture.png)

*Original architecture diagram from my final-year project.*

For the database relationships and the reasoning behind key implementation choices, see [Architecture and design decisions](docs/architecture.md).

## Getting started

### 1. Clone the repository

```bash
git clone https://github.com/dtabs17/AI-Career-Coach.git
cd AI-Career-Coach
```

### 2. Install dependencies

Install backend dependencies:

```bash
cd backend
npm ci
```

Install frontend dependencies:

```bash
cd ../frontend
npm ci
```

### 3. Create a PostgreSQL database

Create a local PostgreSQL database for the project. The exact command depends on how PostgreSQL is installed on your machine, but a typical CLI example looks like this:

```bash
createdb ai_career_coach
```

If you prefer pgAdmin, create a new database there instead.

### 4. Load the schema and seed data

From the project root, load the schema file first and the lookup seed second.

```bash
psql -d ai_career_coach -f ai_career_coach.sql
psql -d ai_career_coach -f lookup_seed.sql
psql -d ai_career_coach -f backend/migrations/001_ai_usage_limits.sql
```

- `ai_career_coach.sql` creates the database schema
- `lookup_seed.sql` loads roles, skills and their mappings
- `backend/migrations/001_ai_usage_limits.sql` creates the AI usage counters. Run this migration on existing databases before deploying the updated backend.

### 5. Create the backend `.env` file

Create a `.env` file inside the `backend` folder.

Example:

```env
PORT=3001
NODE_ENV=development

JWT_SECRET=replace_this_with_a_long_random_secret
JWT_EXPIRES_IN=7d
COOKIE_NAME=access_token

DB_HOST=localhost
DB_PORT=5432
DB_NAME=ai_career_coach
DB_USER=postgres
DB_PASSWORD=your_password
DB_SSL=false

CORS_ORIGIN=http://localhost:5173

OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-4o-mini

ELEVENLABS_API_KEY=your_elevenlabs_api_key

# Optional application-wide AI allowances
OPENAI_DAILY_LIMIT=150
OPENAI_MONTHLY_LIMIT=1000
ELEVENLABS_DAILY_LIMIT=30
ELEVENLABS_MONTHLY_CHAR_LIMIT=10000
```

Notes:

- You can use `DATABASE_URL` instead of the individual `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` values if you prefer a single connection string.
- `DB_SSL` is mainly useful when connecting to managed PostgreSQL services that require SSL.
- `COOKIE_NAME` falls back to `access_token` if you do not set it.
- `JWT_EXPIRES_IN` falls back to `7d` if you do not set it.
- `OPENAI_MODEL` falls back to `gpt-4o-mini` if you do not set it.
- `CORS_ORIGIN` is only needed for local development.
- The current frontend codebase does not require a separate frontend `.env` file.

See [AI usage limits](docs/architecture.md#ai-usage-limits) for default quotas, configuration and billing considerations.

### 6. Run the backend

From the `backend` folder:

```bash
npm run dev
```

This starts the Express server on port `3001` by default.

### 7. Run the frontend

Open a second terminal and start the frontend from the `frontend` folder:

```bash
npm run dev
```

The frontend uses the Vite dev server and proxies `/api` requests to `http://localhost:3001`.

## Development checks

| Directory | Command | Purpose |
| --- | --- | --- |
| `backend` | `npm start` | Start the backend without Nodemon |
| `backend` | `npm test` | Run Jest tests |
| `frontend` | `npm run build` | Build the production frontend |
| `frontend` | `npm run preview` | Preview the production build |
| `frontend` | `npm run lint` | Run ESLint |

To include the PostgreSQL quota tests, set `AI_USAGE_TEST_DATABASE_URL` to a disposable database where the test user can create schemas, then run `npm test` from `backend`. These tests use an isolated schema and do not call AI providers.

## Security and privacy

Passwords are hashed with bcrypt and JWTs are stored in HttpOnly cookies. Login and registration requests are rate-limited, and paid AI requests have persistent per-account and application-wide limits. API responses are not cached by the service worker because they can contain personal data.

See the [security notes](docs/architecture.md#authentication-and-security-notes) for the controls, deployment requirements and limitations.

## API

The Express routes are grouped under `/api`: `auth`, `skills`, `user-skills`, `profile`, `recommendations`, `roles`, `chat`, `planner` and `interviews`.

## Project structure

```text
AI-Career-Coach/
├── backend/
│   ├── migrations/
│   ├── src/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── utils/
│   │   ├── __tests__/
│   │   ├── db.js
│   │   └── server.js
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── auth/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── styles/
│   │   ├── toast/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── public/
│   ├── vite.config.js
│   └── package.json
├── docs/
├── ai_career_coach.sql
├── lookup_seed.sql
└── README.md
```

## Current limitations

- Skill levels are self-reported, and recommendations depend on the seeded role and skill catalogue.
- AI feedback depends on the external model and prompts.
- Automated tests focus on backend behaviour rather than full browser workflows.
- The installable app shell can open offline, but API features require a connection.

## Author

**David Adebanwo**
