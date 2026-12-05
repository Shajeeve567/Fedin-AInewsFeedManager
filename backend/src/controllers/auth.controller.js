import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createNewUser, findByEmail } from "../repositories/user.repository.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // bcrypt ignores anything past 72 bytes

// Compared against when the email is unknown, so a missing account takes as
// long to reject as a wrong password and response time doesn't reveal which.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", 10);

export const redirectToDashboard = (req, res) => {
    if (!req.user) {
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/login?error=oauth`);
    }

    const token = jwt.sign(
        { userId: req.user.id, email: req.user.email, role: req.user.role },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
    );

    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/oauth/callback?token=${token}`);
}

export const register = async (req, res) => {
    const { email, password } = req.body ?? {};

    if (typeof email !== "string" || email.length > 254 || !EMAIL_RE.test(email)) {
        return res.status(400).json({ error: "A valid email address is required." });
    }
    if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
        return res.status(400).json({ error: `Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters.` });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        // Role is never taken from the request. Promote admins directly in the database.
        await createNewUser({
            email,
            password: hashedPassword,
            role: "USER",
            preferences: {}
        });
        res.status(201).json({ message: "New User created!" });
    } catch (error) {
        if (error?.code === "P2002") {
            return res.status(409).json({ error: "An account with this email already exists." });
        }
        console.error("Registration crash:", error);
        res.status(500).json({ error: "Internal server error." });
    }
}

export const login = async (req, res) => {
    try {
        const { email, password } = req.body ?? {};
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ error: "Invalid credentials" });
        }

        const user = await findByEmail(email);

        // Google-only accounts have no password; treat them like a wrong password.
        const isMatch = await bcrypt.compare(password, user?.password || DUMMY_HASH);
        if (!user?.password || !isMatch) {
            return res.status(400).json({ error: "Invalid credentials" });
        }

        const token = jwt.sign(
            { userId: user.id, email: user.email, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
        );
        res.json({ token, message: "Login successful!" });
    } catch (error) {
        console.error("Login crash:", error);
        res.status(500).json({ error: "Internal server error." });
    }
}
