const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

jest.mock("../db", () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock("../utils/openai", () => ({
    generateCoachReply: jest.fn(),
    generateInterviewQuestion: jest.fn(),
    evaluateAnswer: jest.fn(),
}));

const { pool } = require("../db");
const { generateCoachReply, generateInterviewQuestion, evaluateAnswer } = require("../utils/openai");
const client = { query: jest.fn(), release: jest.fn() };
const chatRoutes = require("../routes/chat");
const interviewRoutes = require("../routes/interview");

const originalFetch = global.fetch;
const originalSecret = process.env.JWT_SECRET;
const originalCookieName = process.env.COOKIE_NAME;
const secret = "local-test-secret";
let server;
let origin;

beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    process.env.COOKIE_NAME = "access_token";
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/chat", chatRoutes);
    app.use("/api/interviews", interviewRoutes);
    await new Promise((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
    global.fetch = jest.fn();
    pool.query.mockReset();
    client.query.mockReset().mockResolvedValue({ rowCount: 1, rows: [] });
    pool.connect.mockReset().mockResolvedValue(client);
    client.release.mockClear();
    generateCoachReply.mockReset();
    generateInterviewQuestion.mockReset();
    evaluateAnswer.mockReset();
});

afterEach(() => {
    global.fetch = originalFetch;
});

afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (originalCookieName === undefined) delete process.env.COOKIE_NAME;
    else process.env.COOKIE_NAME = originalCookieName;
});

function request(path, { user, body, method = "POST" } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (user) {
        const token = jwt.sign({}, secret, { subject: String(user) });
        headers.Cookie = `access_token=${token}`;
    }
    return originalFetch(origin + path, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
}

const ttsPath = "/api/interviews/tts";

test("requires authentication before accepting speech requests", async () => {
    const response = await request(ttsPath, { body: { text: "Question?" } });
    expect(response.status).toBe(401);
    expect(global.fetch).not.toHaveBeenCalled();
});

test.each([{}, { text: 123 }, { text: " " }, { text: "x".repeat(1501) }])(
    "rejects invalid speech input without calling the provider",
    async (body) => {
        const response = await request(ttsPath, { user: 1, body });
        expect(response.status).toBe(400);
        expect(global.fetch).not.toHaveBeenCalled();
        expect(pool.connect).not.toHaveBeenCalled();
    }
);

test("accepts the maximum speech length and applies a timeout", async () => {
    global.fetch.mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    const response = await request(ttsPath, {
        user: 2,
        body: { text: "x".repeat(1500) },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("audio/mpeg");
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
    const options = global.fetch.mock.calls[0][1];
    expect(JSON.parse(options.body).text).toHaveLength(1500);
    expect(options.signal.aborted).toBe(false);
});

test("does not expose upstream speech error details", async () => {
    global.fetch.mockResolvedValue(new Response("Private upstream detail", { status: 429 }));
    const response = await request(ttsPath, { user: 3, body: { text: "Question?" } });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "Speech service is unavailable." });
});

test("rejects an exhausted quota before contacting ElevenLabs", async () => {
    client.query.mockImplementation(async (sql) => ({
        rowCount: sql.includes("INSERT INTO ai_usage_limits") ? 0 : 1,
    }));
    const response = await request(ttsPath, { user: 4, body: { text: "Question?" } });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalled();
});

test("does not call ElevenLabs if quota tracking fails", async () => {
    client.query.mockImplementation(async (sql) => {
        if (sql.includes("INSERT INTO ai_usage_limits")) throw new Error("Database unavailable");
        return { rowCount: 1 };
    });
    const response = await request(ttsPath, { user: 5, body: { text: "Question?" } });
    expect(response.status).toBe(500);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
    await response.text();
});

test("reserves the actual speech length before calling the provider, even when it fails", async () => {
    global.fetch.mockImplementation(async () => {
        expect(client.query).toHaveBeenLastCalledWith("COMMIT");
        return new Response("Provider unavailable", { status: 503 });
    });
    const response = await request(ttsPath, { user: 6, body: { text: "Question?" } });
    expect(response.status).toBe(502);
    expect(client.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO ai_usage_limits"),
        ["elevenlabs", "global", "month", 9, 10000]
    );
    expect(client.query).not.toHaveBeenCalledWith("ROLLBACK");
});

test.each([1, 2])("reserves the required OpenAI calls for an interview answer (%i)", async (units) => {
    client.query.mockImplementation(async (sql) => {
        if (sql.includes("SELECT * FROM interview_sessions")) {
            return { rows: [{ user_id: 7, status: "in_progress", current_question_number: units === 1 ? 3 : 1, total_questions: 3, role_id: 1 }] };
        }
        if (sql.includes("SELECT * FROM interview_turns")) {
            return { rows: [{ id: 1, question: "Question?" }] };
        }
        if (sql.includes("SELECT title FROM career_roles")) return { rows: [{ title: "Developer" }] };
        if (sql.includes("INSERT INTO ai_usage_limits")) return { rowCount: 0 };
        return { rowCount: 1, rows: [] };
    });
    const response = await request("/api/interviews/sessions/1/answer", { user: 7, body: { answer: "Answer" } });
    expect(response.status).toBe(429);
    expect(client.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO ai_usage_limits"),
        ["openai", "user:7", "minute", units, 5]
    );
    expect(evaluateAnswer).not.toHaveBeenCalled();
    expect(generateInterviewQuestion).not.toHaveBeenCalled();
});

test("does not reserve chat allowance for another account's session", async () => {
    client.query.mockResolvedValue({ rows: [{ user_id: 9 }] });
    const response = await request("/api/chat/sessions/1/messages", { user: 8, body: { content: "Hello" } });
    expect(response.status).toBe(403);
    expect(client.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO ai_usage_limits"))).toBe(false);
    expect(generateCoachReply).not.toHaveBeenCalled();
});

test("does not limit read-only interview history", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    const response = await request("/api/interviews/sessions", { user: 9, method: "GET" });
    expect(response.status).toBe(200);
    expect(pool.connect).not.toHaveBeenCalled();
});
