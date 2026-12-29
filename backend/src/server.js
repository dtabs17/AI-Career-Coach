/**
 * Express entry point for the API and production SPA host.
 */
require("dotenv").config();
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const path = require("path");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// Respect the upstream proxy in production so secure cookies and IP-related
// Express helpers behave correctly behind Render or a similar platform.
if (isProd) app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  });
  next();
});

app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());


// CORS is only needed during local frontend-to-backend development.
if (!isProd && process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN, credentials: true }));
}

app.use("/api/auth", require("./routes/auth"));
app.use("/api/skills", require("./routes/skills"));
app.use("/api/user-skills", require("./routes/userSkills"));
app.use("/api/profile", require("./routes/profile"));
app.use("/api/recommendations", require("./routes/recommendations"));
app.use("/api/roles", require("./routes/roles"));
app.use("/api/chat", require("./routes/chat"));
app.use("/api/planner", require("./routes/planner"));
app.use("/api/interviews", require("./routes/interview"));


// In production the same Express process serves the built React app and
// falls back to index.html for client-side routes.
if (isProd) {
  const distPath = path.join(__dirname, "..", "..", "frontend", "dist");
  console.log("Serving frontend from:", distPath);
  app.use(express.static(distPath));


  app.get("/{*splat}", (req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });
}

// Keep internal errors opaque in production while preserving full messages
// locally to speed up debugging.
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large" });
  }
  console.error(err);
  const message =
    isProd ? "Server error" : (err.message || "Server error");
  res.status(500).json({ error: message });
});

const port = process.env.PORT || 3001;
if (require.main === module) app.listen(port);

module.exports = app;
