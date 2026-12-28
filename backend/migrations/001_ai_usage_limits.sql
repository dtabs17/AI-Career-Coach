CREATE TABLE IF NOT EXISTS ai_usage_limits (
    provider text NOT NULL,
    scope text NOT NULL,
    period text NOT NULL,
    window_start timestamp without time zone NOT NULL,
    used integer NOT NULL CHECK (used >= 0),
    PRIMARY KEY (provider, scope, period)
);
