import { Router } from "express"
import { register, login, redirectToDashboard } from "../../controllers/auth.controller.js"
import passport from "passport";
import { rateLimit } from "../../middleware/rateLimit.js";

const router = Router();

// Slows password guessing and mass sign-ups: 20 attempts per IP per 15 minutes.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: "Too many attempts. Please wait a few minutes and try again.",
});

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);

router.get("/google", passport.authenticate("google", { scope: ["profile", "email"], session: false }));

router.get(
    "/google/callback",
    passport.authenticate("google", { session: false, failureRedirect: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/login?error=oauth` }),
    redirectToDashboard
);

export default router;
