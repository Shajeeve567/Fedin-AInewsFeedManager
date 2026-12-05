import { Router } from "express"
import { getUserById, updateUserPreference } from "../../controllers/user.controller.js"
import {
  getUserSources,
  addExistingSource,
  createAndAssignSource,
  removeUserSource
} from "../../controllers/userSource.controller.js"
import { verifyToken, requireSelf } from "../../middleware/authMiddleware.js"
import { rateLimit } from "../../middleware/rateLimit.js"

const router = Router()

// Each new source makes the server fetch a URL: 10 per user per hour.
const customSourceLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => req.user.userId,
  message: "You've added a lot of sources recently. Please try again later.",
})

router.use(verifyToken)

router.get("/:id", requireSelf("id"), getUserById)
router.put("/:id/preferences", requireSelf("id"), updateUserPreference)

router.get("/:userId/sources", requireSelf("userId"), getUserSources)
router.post("/:userId/sources", requireSelf("userId"), addExistingSource)
router.post("/:userId/sources/custom", requireSelf("userId"), customSourceLimiter, createAndAssignSource)
router.delete("/:userId/sources/:sourceId", requireSelf("userId"), removeUserSource)

export default router
