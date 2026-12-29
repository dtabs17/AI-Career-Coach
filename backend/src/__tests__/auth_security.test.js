const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

jest.mock("../db", () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));

const { pool } = require("../db");
const app = require("../server");
const secret = "local-auth-test-secret";
const originalSecret = process.env.JWT_SECRET;
const originalCookieName = process.env.COOKIE_NAME;
let server;
let origin;

beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    process.env.COOKIE_NAME = "access_token";
    // Simulate the single trusted proxy configured by the production server.
    app.set("trust proxy", 1);
    await new Promise((resolve) => {
        server = app.listen(0, "127.0.0.1", resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
    pool.query.mockReset().mockResolvedValue({ rowCount: 0, rows: [] });
});

afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (originalCookieName === undefined) delete process.env.COOKIE_NAME;
    else process.env.COOKIE_NAME = originalCookieName;
});

function request(action, body, ip) {
    return fetch(`${origin}/api/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
        body: JSON.stringify(body),
    });
}

const valid = { email: "student@example.test", password: "a long passphrase" };

test.each([
    { email: "invalid-email", password: valid.password },
    { email: valid.email, password: "x" },
    { email: valid.email, password: "é".repeat(37) },
    { email: valid.email, password: {} },
    { email: 123, password: valid.password },
])("rejects invalid registration without querying the database", async (body) => {
    const response = await request("register", body, "192.0.2.1");
    expect(response.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
});

test("registers a valid account with a hashed password and signed cookie", async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 7, email: valid.email }] });
    const response = await request("register", valid, "192.0.2.2");

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 7, email: valid.email });
    const [, args] = pool.query.mock.calls[1];
    expect(await bcrypt.compare(valid.password, args[1])).toBe(true);
    const cookie = response.headers.get("set-cookie");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(jwt.verify(cookie.match(/access_token=([^;]+)/)[1], secret).sub).toBe("7");
});

test("handles a concurrent registration conflict without issuing a cookie", async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })
        .mockResolvedValueOnce({ rowCount: 0, rows: [] });
    const response = await request("register", valid, "192.0.2.3");

    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(pool.query.mock.calls[1][0]).toContain("ON CONFLICT (email) DO NOTHING");
});

test("preserves login for an existing account with a short password and legacy email", async () => {
    const passwordHash = await bcrypt.hash("x", 4);
    pool.query.mockResolvedValue({ rowCount: 1, rows: [{
        id: 7, email: "legacy-email", password_hash: passwordHash,
    }] });
    const response = await request("login", { email: "legacy-email", password: "x" }, "192.0.2.4");

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
});

test("rejects a malformed login password before querying the database", async () => {
    const response = await request("login", { email: valid.email, password: {} }, "192.0.2.5");
    expect(response.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
});

test("registration throttles before database or password work; a different client is unaffected", async () => {
    for (let i = 0; i < 10; i++) {
        expect((await request("register", {}, "192.0.2.6")).status).toBe(400);
    }
    const blocked = await request("register", valid, "192.0.2.6");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await request("register", {}, "192.0.2.7")).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
});

test("login limits an IP across email changes and ignores untrusted earlier proxy entries", async () => {
    for (let i = 0; i < 30; i++) {
        const response = await request("login", { email: `person${i}@example.test`, password: "wrong" },
            `198.51.100.${i + 1}, 192.0.2.8`);
        expect(response.status).toBe(401);
    }
    const blocked = await request("login", valid, "198.51.100.99, 192.0.2.8");
    expect(blocked.status).toBe(429);
    expect(pool.query).toHaveBeenCalledTimes(30);
    expect((await request("login", valid, "192.0.2.9")).status).toBe(401);
});

test("login by email is throttled across client IPs and email case changes", async () => {
    for (let i = 0; i < 15; i++) {
        const response = await request("login", { email: "target@example.test", password: "wrong" },
            `203.0.113.${i + 1}`);
        expect(response.status).toBe(401);
    }
    const blocked = await request("login", { email: "TARGET@example.test", password: "wrong" }, "203.0.113.16");
    expect(blocked.status).toBe(429);
    expect(pool.query).toHaveBeenCalledTimes(15);
});

test("successful logins do not consume the failed-attempt email allowance", async () => {
    const passwordHash = await bcrypt.hash("correct", 4);
    pool.query.mockResolvedValue({ rowCount: 1, rows: [{
        id: 8, email: "returning@example.test", password_hash: passwordHash,
    }] });
    for (let i = 0; i < 16; i++) {
        const response = await request("login", { email: "returning@example.test", password: "correct" }, "192.0.2.10");
        expect(response.status).toBe(200);
    }
});

test("malformed JSON receives a safe client error and baseline security headers", async () => {
    const response = await fetch(origin + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"password":"synthetic-private-value"',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-powered-by")).toBeNull();
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(pool.query).not.toHaveBeenCalled();
});
