import { Router } from "express"
import { getArticles, getArticleById, interactWithArticle, queueSummarize } from "../../controllers/article.controller.js"
import { verifyToken } from "../../middleware/authMiddleware.js"
import { rateLimit } from "../../middleware/rateLimit.js"

const router = Router();

// Each summary spends paid AI quota: 5 requests per user per minute.
const summarizeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 5,
    keyGenerator: (req) => req.user.userId,
    message: "Too many summary requests. Please wait a minute.",
});

router.use(verifyToken);

router.get("/", getArticles);
router.get("/:id", getArticleById);
router.post("/:id/interact", interactWithArticle);
router.post("/:id/summarize", summarizeLimiter, queueSummarize);

export default router;
