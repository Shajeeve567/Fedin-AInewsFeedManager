import passport from "passport";
import { Strategy as GoogleStrategy } from 'passport-google-oauth20'
import prisma from "../database/prisma.js"

// Exported so it can be tested without a real Google round trip.
// Calling done(null, false) sends the user to the route's failureRedirect.
export async function googleVerify(accessToken, refreshToken, profile, done) {
  try {
    const email = profile.emails?.[0]?.value;
    const verified = profile.emails?.[0]?.verified;
    const emailVerified = verified === true || verified === "true";

    if (!email || !emailVerified) {
      return done(null, false);
    }

    // 1. Already linked by googleId — normal returning OAuth user
    let user = await prisma.user.findUnique({ where: { googleId: profile.id } });
    if (user) return done(null, user);

    user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      // 2. An account with this email exists already.
      if (user.googleId && user.googleId !== profile.id) {
        // It belongs to a different Google identity; never re-point it.
        return done(null, false);
      }

      // Registration never checked that the email belonged to whoever set the
      // password, so that password may be an attacker's. Google has now proved
      // this person owns the email, so the password is removed when linking.
      // The owner signs in with Google from now on.
      user = await prisma.user.update({
        where: { id: user.id },
        data: { googleId: profile.id, provider: "google", password: null },
      });
      return done(null, user);
    }

    // 3. Brand new user
    user = await prisma.user.create({
      data: {
        email,
        googleId: profile.id,
        provider: "google",
        name: profile.displayName,
        role: "USER",
        preferences: {},
      },
    });
    return done(null, user);
  } catch (err) {
    return done(err, null);
  }
}

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID || "mock_client_id",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "mock_client_secret",
      callbackURL: process.env.GOOGLE_CALLBACK_URL || "/api/auth/google/callback",
      proxy: true,
    },
    googleVerify
  )
);

export default passport;
