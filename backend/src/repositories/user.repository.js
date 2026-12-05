import prisma from "../database/prisma.js"

// Fields that are safe to send to a client. Never add password or googleId here.
const PUBLIC_FIELDS = {
    id: true,
    email: true,
    name: true,
    role: true,
    provider: true,
    preferences: true,
    createdAt: true,
}

export async function findById(id) {
    return prisma.user.findUnique({ where: { id } })
}

export async function findPublicById(id) {
    return prisma.user.findUnique({ where: { id }, select: PUBLIC_FIELDS })
}

export async function findByEmail(email) {
    return prisma.user.findUnique({ where: { email } })
}

export async function updatePreferences(id, preferences) {
    return prisma.user.update({
        where: { id },
        data: { preferences }
    })
}

export async function createNewUser(data) {
    return prisma.user.create({ data })
}