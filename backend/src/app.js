import express from "express";

import healthRoutes from "./api/routes/health.routes.js"
import articleRoutes from "./api/routes/articles.routes.js"
import sourcesRoutes from "./api/routes/source.routes.js"
import feedRoutes from "./api/routes/feed.routes.js"
import userRoutes from "./api/routes/user.routes.js"
import authRoutes from "./api/routes/authRoutes.js"
import cors from "cors"
import passport from "./config/passport.js"

const app = express();

// On Vercel, requests arrive through one proxy hop. Trusting it makes req.ip
// the real client address, which the rate limiters key on. Elsewhere it stays
// off so clients can't spoof X-Forwarded-For.
if (process.env.VERCEL) app.set("trust proxy", 1);

app.use(express.json());
app.use(passport.initialize());
app.use(cors({ origin: process.env.FRONTEND_URL }));

app.use('/api/health', healthRoutes);
app.use('/api/articles', articleRoutes);
app.use('/api/sources', sourcesRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/users', userRoutes);
app.use('/api/auth', authRoutes)
app.use((err, req, res, next) => {
    const status = err.statusCode || err.status || 500
    // Don't send internal error details (e.g. database errors) to clients.
    if (status >= 500) console.error(err)
    res.status(status).json({
        error: status >= 500 ? "Internal server error" : (err.message || "Request failed")
    })
})

export default app;