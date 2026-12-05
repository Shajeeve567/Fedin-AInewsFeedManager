import jwt from "jsonwebtoken";

export const verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "No token, authorization denied!" });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
        if (!decoded?.userId) throw new Error("Token has no userId");
        req.user = decoded;
        next();
    } catch (error) {
        return res.status(401).json({ message: "Token is not valid" });
    }
}

export const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
    }
    next();
}

// Only lets users reach their own records: the named route param must equal
// the userId in their token. Use after verifyToken.
export const requireSelf = (param) => (req, res, next) => {
    if (!req.user?.userId || req.params[param] !== req.user.userId) {
        return res.status(403).json({ error: "You can only access your own account" });
    }
    next();
}
