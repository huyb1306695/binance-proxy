const express = require("express");
const cors = require("cors");
const { createProxyMiddleware } = require("http-proxy-middleware");

const app = express();
app.use(cors());
const PORT = process.env.PORT || 3000;

const BINANCE_BASES = [
  "https://api.binance.com",
  "https://api1.binance.com",
  "https://api-gcp.binance.com",
];

app.use((req, _res, next) => {
  if (/^\/(ping|_egress_google|_test_binance_ping|p|api|bx)\b/i.test(req.path)) {
    console.log(new Date().toISOString(), req.method, req.url);
  }
  next();
});

function makeProxy(target) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    xfwd: false,
    ws: false,
    secure: true,
    headers: {
      accept: "application/json, text/plain, */*",
      "user-agent": "Mozilla/5.0",
      "cache-control": "no-cache",
      pragma: "no-cache",
    },
    pathRewrite: (path) => "/api" + path,
    onProxyReq: (proxyReq) => {
      [
        "origin","referer","sec-ch-ua","sec-ch-ua-mobile","sec-ch-ua-platform",
        "sec-fetch-dest","sec-fetch-mode","sec-fetch-site",
        "x-forwarded-for","x-forwarded-host","x-forwarded-proto",
        "cf-connecting-ip","cf-ipcountry","x-real-ip","forwarded",
        "accept-encoding"
      ].forEach(h => { try { proxyReq.removeHeader(h); } catch {} });
    },
    onProxyRes: (proxyRes, req) => {
      console.log("↪ upstream", proxyRes.statusCode, req.originalUrl, "via", target);
    },
    onError: (err, _req, res) => {
      if (!res.headersSent) res.status(502).json({ ok: false, error: String(err) });
    },
    logLevel: "silent",
  });
}

function proxyWithFallback(req, res) {
  let i = 0;
  const nextBase = () => {
    if (i >= BINANCE_BASES.length) {
      return res.status(502).json({ ok: false, error: "All Binance bases failed" });
    }
    const proxy = makeProxy(BINANCE_BASES[i++]);
    proxy(req, res, (err) => {
      if (err && !res.headersSent) nextBase();
    });
  };
  nextBase();
}

app.all("/", (_req, res) => res.status(200).send("Proxy is UP"));
app.all("/ping", (req, res) => res.status(200).json({ ok: true, method: req.method }));

app.get("/_egress_google", async (_req, res) => {
  try {
    const r = await fetch("https://www.google.com");
    res.json({ ok: r.ok, status: r.status });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.get("/_test_binance_ping", async (_req, res) => {
  try {
    const r = await fetch("https://api.binance.com/api/v3/ping");
    res.status(r.status).json({ ok: r.ok, status: r.status });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.use("/p", proxyWithFallback);
app.use("/api", proxyWithFallback);
app.use("/bx", proxyWithFallback);

app.listen(PORT, () => console.log("Proxy running on port", PORT));
