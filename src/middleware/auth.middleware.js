import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { getCollections } from "../config/db.js";
import { isValidObjectId, sanitizeUser, toObjectId } from "../utils/mongo.js";
import { ApiError } from "./error.middleware.js";
import { ROLES, OWNER_STATUSES } from "../utils/constants.js";

const jwks = createRemoteJWKSet(
  new URL(`${env.betterAuthUrl}/api/auth/jwks`),
);

async function resolveUserFromRequest(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  let payload;
  try {
    const result = await jwtVerify(token, jwks, {
      issuer: env.betterAuthUrl,
      audience: env.betterAuthUrl,
    });
    payload = result.payload;
  } catch {
    return null;
  }

  const userId = typeof payload.id === "string" ? payload.id : payload.sub;
  if (!userId || !isValidObjectId(userId)) return null;

  const { users } = getCollections();
  const user = await users.findOne({ _id: toObjectId(userId) });
  if (!user) return null;

  return sanitizeUser(user);
}

export const verifyToken = async (req, _res, next) => {
  try {
    const user = await resolveUserFromRequest(req);
    if (!user) {
      next(new ApiError(401, "Unauthorized. Please sign in to continue."));
      return;
    }
    if (user.isBanned) {
      next(new ApiError(403, "Your account has been banned or suspended."));
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

export const optionalAuth = async (req, _res, next) => {
  try {
    const user = await resolveUserFromRequest(req);
    if (user && !user.isBanned) {
      req.user = user;
    }
    next();
  } catch {
    next();
  }
};

export const verifyCustomer = (req, _res, next) => {
  if (!req.user) {
    next(new ApiError(401, "Unauthorized."));
    return;
  }
  if (req.user.role !== ROLES.CUSTOMER) {
    next(new ApiError(403, "Customer access required."));
    return;
  }
  next();
};

export const verifyOwner = (req, _res, next) => {
  if (!req.user) {
    next(new ApiError(401, "Unauthorized."));
    return;
  }
  if (req.user.role !== ROLES.OWNER) {
    next(new ApiError(403, "Owner access required."));
    return;
  }
  next();
};

export const verifyApprovedOwner = (req, _res, next) => {
  if (!req.user) {
    next(new ApiError(401, "Unauthorized."));
    return;
  }
  if (req.user.role !== ROLES.OWNER) {
    next(new ApiError(403, "Owner access required."));
    return;
  }
  if (req.user.ownerStatus !== OWNER_STATUSES.APPROVED) {
    next(
      new ApiError(
        403,
        "Your owner account is pending admin approval. You cannot perform this action yet.",
      ),
    );
    return;
  }
  next();
};

export const verifyAdmin = (req, _res, next) => {
  if (!req.user) {
    next(new ApiError(401, "Unauthorized."));
    return;
  }
  if (req.user.role !== ROLES.ADMIN) {
    next(new ApiError(403, "Admin access required."));
    return;
  }
  next();
};

export const verifyOwnerOrAdmin = (req, _res, next) => {
  if (!req.user) {
    next(new ApiError(401, "Unauthorized."));
    return;
  }
  if (req.user.role === ROLES.ADMIN) {
    next();
    return;
  }
  if (
    req.user.role === ROLES.OWNER &&
    req.user.ownerStatus === OWNER_STATUSES.APPROVED
  ) {
    next();
    return;
  }
  next(new ApiError(403, "Approved owner or admin access required."));
};
