import * as userRepo from "../repositories/user.repository.js";

export const getUserById = async (req, res, next) => {
    const { id } = req.params;
    const foundUser = await userRepo.findPublicById(id);

    if (!foundUser) {
        const error = new Error(`User with ID ${id} not found`);
        error.statusCode = 404;
        return next(error);
    }
    return res.status(200).json({ status: 'success', data: foundUser });
}

export const updateUserPreference = async (req, res, next) => {
    const { id } = req.params;
    const foundUser = await userRepo.findPublicById(id);
    if (!foundUser) {
        const error = new Error(`User with ID ${id} not found`);
        error.statusCode = 404;
        return next(error);
    }

    await userRepo.updatePreferences(id, req.body);
    res.status(200).json({ status: "success" });
}
