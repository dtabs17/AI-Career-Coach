const { Pool } = require("pg");
const fs = require("node:fs");
const path = require("node:path");

const url = process.env.AI_USAGE_TEST_DATABASE_URL;
const schema = `ai_quota_test_${process.pid}_${Date.now()}`;
const mockPool = url ? new Pool({ connectionString: url, options: `-c search_path=${schema}` }) : null;

jest.mock("../db", () => ({ pool: mockPool }));
const { allowAiRequest } = require("../middleware/ai_usage_limits");

const databaseSuite = url ? describe : describe.skip;
databaseSuite("AI usage limits in PostgreSQL", () => {
    beforeAll(async () => {
        await mockPool.query(`CREATE SCHEMA ${schema}`);
        const migration = fs.readFileSync(path.join(__dirname, "../../migrations/001_ai_usage_limits.sql"), "utf8");
        await mockPool.query(migration);
        await mockPool.query(migration);
    });

    beforeEach(async () => {
        await mockPool.query("TRUNCATE ai_usage_limits");
    });

    afterAll(async () => {
        try {
            await mockPool.query(`DROP SCHEMA ${schema} CASCADE`);
        } finally {
            await mockPool.end();
        }
    });

    function reserve(user, provider = "openai", options) {
        const res = { set: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
        return allowAiRequest(res, user, provider, options);
    }

    async function setUsage(provider, scope, period, used) {
        await mockPool.query(
            "INSERT INTO ai_usage_limits VALUES ($1, $2, $3, date_trunc($3, statement_timestamp() AT TIME ZONE 'UTC'), $4)",
            [provider, scope, period, used]
        );
    }

    async function usage(provider, scope, period) {
        const { rows } = await mockPool.query(
            "SELECT used FROM ai_usage_limits WHERE provider = $1 AND scope = $2 AND period = $3",
            [provider, scope, period]
        );
        return rows[0]?.used ?? 0;
    }

    test("concurrent requests cannot exceed an account's daily allowance", async () => {
        await setUsage("openai", "user:1", "day", 47);
        const results = await Promise.all(Array.from({ length: 10 }, () => reserve(1)));
        expect(results.filter(Boolean)).toHaveLength(3);
        expect(await usage("openai", "user:1", "day")).toBe(50);
        expect(await usage("openai", "global", "day")).toBe(3);
        expect(await reserve(2)).toBe(true);
        expect(await reserve(1, "elevenlabs")).toBe(true);
    });

    test("global daily cap is enforced across accounts and rejected reservations roll back", async () => {
        await setUsage("openai", "global", "day", 147);
        const results = await Promise.all(Array.from({ length: 12 }, (_, i) => reserve(i + 1)));
        expect(results.filter(Boolean)).toHaveLength(3);
        expect(await usage("openai", "global", "day")).toBe(150);
        expect(await usage("openai", "global", "month")).toBe(3);
        expect(await usage("openai", "user:99", "day")).toBe(0);
        expect(await reserve(99)).toBe(false);
        expect(await usage("openai", "user:99", "day")).toBe(0);
    });

    test("a two-call answer is refused atomically when only one unit remains", async () => {
        await setUsage("openai", "user:1", "day", 49);
        expect(await reserve(1, "openai", { units: 2 })).toBe(false);
        expect(await usage("openai", "user:1", "minute")).toBe(0);
        expect(await usage("openai", "user:1", "day")).toBe(49);
        expect(await reserve(1)).toBe(true);
    });

    test("expired minute, day and month buckets are replaced without creating extra rows", async () => {
        await reserve(1);
        await mockPool.query("UPDATE ai_usage_limits SET window_start = window_start - INTERVAL '2 months', used = 100000");
        expect(await reserve(1)).toBe(true);
        const { rows } = await mockPool.query("SELECT used FROM ai_usage_limits");
        expect(rows).toHaveLength(4);
        expect(rows.every(row => row.used === 1)).toBe(true);
    });

    test("monthly speech allowance uses characters and survives separate connections", async () => {
        await setUsage("elevenlabs", "global", "month", 9000);
        expect(await reserve(1, "elevenlabs", { monthlyUnits: 900 })).toBe(true);
        expect(await reserve(2, "elevenlabs", { monthlyUnits: 101 })).toBe(false);
        expect(await reserve(2, "elevenlabs", { monthlyUnits: 100 })).toBe(true);
        expect(await usage("elevenlabs", "global", "month")).toBe(10000);
        expect(await usage("elevenlabs", "global", "day")).toBe(2);
    });

    test("monthly OpenAI limit is shared across accounts", async () => {
        await setUsage("openai", "global", "month", 999);
        expect(await reserve(1)).toBe(true);
        expect(await reserve(2)).toBe(false);
        expect(await usage("openai", "global", "day")).toBe(1);
        expect(await usage("openai", "global", "month")).toBe(1000);
    });

    test("minute allowance counts provider calls rather than HTTP requests", async () => {
        await setUsage("openai", "user:1", "minute", 4);
        expect(await reserve(1, "openai", { units: 2 })).toBe(false);
        expect(await reserve(1)).toBe(true);
        expect(await usage("openai", "user:1", "minute")).toBe(5);
    });
});
