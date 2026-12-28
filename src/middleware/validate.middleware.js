import { ApiError } from "./error.middleware.js";
import { isValidObjectId } from "../utils/mongo.js";

export function requireFields(fields) {
  return (req, _res, next) => {
    const missing = fields.filter((field) => {
      const value = req.body?.[field];
      return value === undefined || value === null || String(value).trim() === "";
    });
    if (missing.length > 0) {
      next(
        new ApiError(400, `Missing required field(s): ${missing.join(", ")}`),
      );
      return;
    }
    next();
  };
}

export function validateObjectIdParam(paramName = "id") {
  return (req, _res, next) => {
    const value = req.params?.[paramName];
    if (!isValidObjectId(value)) {
      next(new ApiError(400, `Invalid ${paramName}.`));
      return;
    }
    next();
  };
}
