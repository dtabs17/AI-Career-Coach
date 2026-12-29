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

You'll need Git, Node.js 24 LTS (with npm) and PostgreSQL 17 or 18, including the `psql` and `createdb` command-line tools. Use the latest patch releases.

### 1. Clone the repository and install dependencies

```bash
git clone https://github.com/dtabs17/AI-Career-Coach.git
cd AI-Career-Coach
npm ci --prefix backend
npm ci --prefix frontend
```

### 2. Set up the database

From the project root, create a new local database and load the schema, lookup data and AI usage migration:

```bash
createdb -h localhost -U postgres ai_career_coach
psql -X -h localhost -U postgres -d ai_career_coach --set=ON_ERROR_STOP=1 --single-transaction -f ai_career_coach.sql -f lookup_seed.sql -c "SET search_path TO public" -f backend/migrations/001_ai_usage_limits.sql
```

Replace `postgres` with your local PostgreSQL username if needed. You can also create the database in DBeaver or pgAdmin. Make sure the PostgreSQL command-line tools are on your PATH before running the commands.

The restore stops on the first error and rolls back if any part fails. Only run it on a new, empty database. The SQL dumps contain `psql` commands, so use `psql` rather than pasting them into a SQL editor.

For an existing database, back it up and apply only the migrations in [backend/migrations](backend/migrations/) that have not already been applied, in numerical order, before deploying code that depends on them. Do not reload the original schema or seed data.

### 3. Configure the backend

Copy [backend/.env.example](backend/.env.example) to `backend/.env` and fill in your database credentials. Generate a random JWT secret with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `JWT_SECRET` to the generated value. OpenAI and ElevenLabs API keys are only needed for features that use those services. Keep the environment file private. The frontend does not need its own environment file.

See [AI usage limits](docs/architecture.md#ai-usage-limits) for default quotas, configuration and billing considerations.

### 4. Run the application

Start the backend and frontend in separate terminals from the project root:

```bash
npm run dev --prefix backend
```

```bash
npm run dev --prefix frontend
```

Open http://localhost:5173. Vite forwards API requests to the backend on port 3001.

## Development checks

| Directory | Command | Purpose |
| --- | --- | --- |
| `backend` | `npm start` | Start the backend without Nodemon |
| `backend` | `npm test` | Run Jest tests |
| `frontend` | `npm run build` | Build the production frontend |
| `frontend` | `npm run preview` | Preview the production build |
| `frontend` | `npm run lint` | Run ESLint |

To include the PostgreSQL quota tests, set `AI_USAGE_TEST_DATABASE_URL` to a disposable database where the test user can create schemas, then run `npm test` from `backend`. These tests use an isolated schema and do not call AI providers. The [CI workflow](.github/workflows/ci.yml) runs the full backend test suite, checks a fresh database setup, lints the frontend and builds it on pull requests and pushes to `main`.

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
