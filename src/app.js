const express = require("express");
const path = require("node:path");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { rateLimit } = require("express-rate-limit");
const pinoHttp = require("pino-http");

const env = require("./config/env");
const logger = require("./config/logger");
const requestId = require("./middleware/request-id");
const healthRoutes = require("./routes/health.routes");
const authRoutes = require("./routes/auth.routes");
const profileRoutes = require("./routes/profile.routes");
const sellerRoutes = require("./routes/seller.routes");
const adminRoutes = require("./routes/admin.routes");
const adminDashboardRoutes = require("./routes/admin-dashboard.routes");
const adminFinanceRoutes = require("./routes/admin-finance.routes");
const adminReturnRoutes = require("./routes/admin-returns.routes");
const productRoutes = require("./routes/product.routes");
const catalogRoutes = require("./routes/catalog.routes");
const orderRoutes = require("./routes/order.routes");
const paymentRoutes = require("./routes/payment.routes");
const shippingRoutes = require("./routes/shipping.routes");
const sellerShippingRoutes = require("./routes/seller-shipping.routes");
const notFound = require("./middleware/not-found");
const errorHandler = require("./middleware/error-handler");
const AppError = require("./utils/app-error");

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);

app.use(requestId);
app.use(pinoHttp({
  logger,
  customProps: (req) => ({ requestId: req.id })
}));
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    // Requests without Origin include server-to-server and health checks.
    if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
    return callback(new AppError(403, "CORS_ORIGIN_DENIED", "Origin is not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "Idempotency-Key"]
}));

app.use(cookieParser());
if (env.MEDIA_UPLOAD_ENABLED === "true") {
  app.use("/media", express.static(path.resolve(process.cwd(), env.MEDIA_UPLOAD_DIR), {
    fallthrough: false,
    dotfiles: "deny",
    index: false,
    immutable: true,
    maxAge: "7d",
    setHeaders(response) {
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    }
  }));
}
// Preserve exact provider callback bytes for signature verification. This must run before express.json().
app.use("/api/v1/payments/webhooks", express.raw({ type: "application/json", limit: "256kb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 10000 : 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
    code: "RATE_LIMIT_EXCEEDED"
  }
}));

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Marketplace API",
    data: { version: "1.0.0", docs: "/api/docs" }
  });
});

app.use("/api/v1/health", healthRoutes);
app.use("/api/v1/catalog", catalogRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/seller", sellerShippingRoutes);
app.use("/api/v1/seller", sellerRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/admin", adminDashboardRoutes);
app.use("/api/v1/admin", adminFinanceRoutes);
app.use("/api/v1/admin/returns", adminReturnRoutes);
app.use("/api/v1/seller", productRoutes);
// Customer routers have router-wide CUSTOMER authorization; mount them after seller routers.
app.use("/api/v1", orderRoutes);
app.use("/api/v1", shippingRoutes);

// Product catalog, seller inventory, cart, checkout and order routes are mounted above.

app.use(notFound);
app.use(errorHandler);

module.exports = app;
