const { pool } = require("../db");

function limit(name, fallback) {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) {
        throw new Error(`Invalid AI usage limit: ${name}`);
    }
    return value;
}

const limits = {
    openai: {
        minute: 5,
        day: 50,
        globalDay: limit("OPENAI_DAILY_LIMIT", 150),
        globalMonth: limit("OPENAI_MONTHLY_LIMIT", 1000),
    },
    elevenlabs: {
        minute: 3,
        day: 20,
        globalDay: limit("ELEVENLABS_DAILY_LIMIT", 30),
        globalMonth: limit("ELEVENLABS_MONTHLY_CHAR_LIMIT", 10000),
    },
};

// One row per provider, scope and period. An expired window is replaced
// rather than creating a new row for every minute or day.
const increment = `
    INSERT INTO ai_usage_limits (provider, scope, period, window_start, used)
    VALUES ($1, $2, $3, date_trunc($3, statement_timestamp() AT TIME ZONE 'UTC'), $4)
    ON CONFLICT (provider, scope, period) DO UPDATE
    SET window_start = EXCLUDED.window_start,
        used = CASE WHEN ai_usage_limits.window_start < EXCLUDED.window_start
                    THEN EXCLUDED.used ELSE ai_usage_limits.used + EXCLUDED.used END
    WHERE ai_usage_limits.window_start < EXCLUDED.window_start
       OR (ai_usage_limits.window_start = EXCLUDED.window_start
           AND ai_usage_limits.used + EXCLUDED.used <= $5)
    RETURNING used
`;

async function allowAiRequest(res, userId, provider, { units = 1, client: existingClient = null, monthlyUnits = units } = {}) {
    const cap = limits[provider];
    const account = `user:${userId}`;
    const buckets = [
        [account, "minute", cap.minute, units],
        [account, "day", cap.day, units],
        ["global", "day", cap.globalDay, units],
        ["global", "month", cap.globalMonth, monthlyUnits],
    ];

    const client = existingClient || await pool.connect();
    try {
        // Commit the reservation before contacting the provider. A failed
        // provider call may still be billable, so its allowance is not refunded.
        await client.query("BEGIN");
        for (const [scope, period, maximum, amount] of buckets) {
            const result = amount > maximum ? { rowCount: 0 } :
                await client.query(increment, [provider, scope, period, amount, maximum]);
            if (!result.rowCount) {
                await client.query("ROLLBACK");
                const error = period === "minute"
                    ? "Too many AI requests. Please try again in a minute."
                    : scope === "global"
                        ? `The AI service has reached its ${period === "day" ? "daily" : "monthly"} usage limit. Please try again ${period === "day" ? "tomorrow" : "next month"} (UTC).`
                        : "You have reached your daily AI allowance. Please try again tomorrow (UTC).";
                if (period === "minute") res.set("Retry-After", "60");
                res.status(429).json({ error });
                return false;
            }
        }
        await client.query("COMMIT");
        return true;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        if (!existingClient) client.release();
    }
}

module.exports = { allowAiRequest };
