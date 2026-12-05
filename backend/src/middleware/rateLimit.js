// Small fixed-window rate limiter kept in memory.
// Limits are per server process: on serverless hosts each instance counts
// separately, so treat these as a floor, not a guarantee. Move the counters
// to Redis if you need a shared limit.
export function rateLimit({
    windowMs,
    max,
    keyGenerator = (req) => req.ip,
    message = "Too many requests, please try again later.",
}) {
    const hits = new Map();

    const sweep = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits) {
            if (entry.resetAt <= now) hits.delete(key);
        }
    }, windowMs);
    sweep.unref?.();

    return (req, res, next) => {
        const key = keyGenerator(req) ?? "unknown";
        const now = Date.now();

        let entry = hits.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }
        entry.count++;

        if (entry.count > max) {
            res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
            return res.status(429).json({ error: message });
        }
        next();
    };
}
