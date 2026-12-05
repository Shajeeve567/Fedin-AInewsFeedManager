import { Router } from "express";
import { getAllSources, getSourceById, addNewSource, editSource, removeSource } from "../../controllers/source.controller.js";
import { verifyToken, requireAdmin } from "../../middleware/authMiddleware.js";

const router = Router();

// The shared source catalogue is admin-only: listing it would reveal other
// users' private feed URLs, and changing it affects everyone. Users manage
// their own subscriptions through /api/users/:userId/sources.
router.use(verifyToken, requireAdmin);

router.get("/", getAllSources);
router.get("/:id", getSourceById);
router.post("/", addNewSource);
router.put("/:id", editSource);
router.delete("/:id", removeSource);

export default router;
