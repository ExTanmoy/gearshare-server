import { getCollections, withTransaction } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { APPLICATION_STATUSES, OWNER_STATUSES, ROLES } from "../../utils/constants.js";
import { isHttpUrl, isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function submitOwnerApplication(user, payload) {
  if (user.role === ROLES.OWNER && user.ownerStatus === OWNER_STATUSES.APPROVED) {
    throw new ApiError(400, "Your account is already an approved owner.");
  }
  if (user.role === ROLES.ADMIN) {
    throw new ApiError(400, "Admin accounts do not need to apply as owners.");
  }

  const businessName = String(payload?.businessName || "").trim();
  const businessDescription = String(payload?.businessDescription || "").trim();
  const nidOrDocument = String(payload?.nidOrDocument || "").trim();

  if (!businessName || !businessDescription || !nidOrDocument) {
    throw new ApiError(
      400,
      "Business name, business description, and NID/document upload are required.",
    );
  }
  if (!isHttpUrl(nidOrDocument)) {
    throw new ApiError(400, "NID/document must be a valid uploaded http(s) URL.");
  }

  const { ownerApplications, users } = getCollections();
  const existingPending = await ownerApplications.findOne({
    customerId: user.id,
    status: "pending",
  });
  if (existingPending) {
    throw new ApiError(409, "You already have a pending owner application.");
  }

  const now = new Date();
  const doc = {
    customerId: user.id,
    customer: {
      name: user.name,
      email: user.email,
      profileImage: user.profileImage || "",
    },
    businessName,
    businessDescription,
    nidOrDocument,
    status: "pending",
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: "",
    createdAt: now,
    updatedAt: now,
  };

  const result = await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const inserted = await ownerApplications.insertOne(doc, opts);
    await users.updateOne(
      { _id: toObjectId(user.id) },
      {
        $set: {
          ownerStatus: OWNER_STATUSES.PENDING,
          businessName,
          businessDescription,
          updatedAt: now,
        },
      },
      opts,
    );
    return inserted;
  });

  // Notify all admins about the new application
  const admins = await users.find({ role: ROLES.ADMIN }).project({ _id: 1 }).toArray();
  await Promise.all(
    admins.map((admin) =>
      createNotification({
        userId: String(admin._id),
        title: "New owner application",
        message: `${user.name} applied to become an owner (${businessName}).`,
        type: "info",
        link: "/dashboard/admin/applications",
      }),
    ),
  );

  return { id: String(result.insertedId), ...doc };
}

export async function getMyOwnerApplications(userId) {
  const { ownerApplications } = getCollections();
  const docs = await ownerApplications
    .find({ customerId: String(userId) })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(serializeId);
}

export async function listOwnerApplications(status = "") {
  const { ownerApplications, users } = getCollections();
  const query = {};
  if (status && APPLICATION_STATUSES.includes(status)) {
    query.status = status;
  }

  const docs = await ownerApplications
    .find(query)
    .sort({ createdAt: -1 })
    .toArray();

  const customerIds = [...new Set(docs.map((d) => d.customerId).filter(isValidObjectId))];
  const customerMap = {};
  if (customerIds.length > 0) {
    const customerDocs = await users
      .find(
        { _id: { $in: customerIds.map(toObjectId) } },
        { projection: { name: 1, email: 1, profileImage: 1, image: 1, role: 1, ownerStatus: 1 } },
      )
      .toArray();
    for (const c of customerDocs) {
      customerMap[String(c._id)] = {
        id: String(c._id),
        name: c.name,
        email: c.email,
        profileImage: c.profileImage || c.image || "",
        role: c.role || "customer",
        ownerStatus: c.ownerStatus || "none",
      };
    }
  }

  return docs.map((d) => ({
    ...serializeId(d),
    customer: customerMap[d.customerId] || d.customer,
  }));
}

export async function reviewOwnerApplication(adminUser, applicationId, { status, rejectionReason = "" }) {
  if (!isValidObjectId(applicationId)) {
    throw new ApiError(400, "Invalid application id.");
  }
  if (!["approved", "rejected"].includes(status)) {
    throw new ApiError(400, "Status must be approved or rejected.");
  }

  const { ownerApplications, users } = getCollections();
  const appDoc = await ownerApplications.findOne({ _id: toObjectId(applicationId) });
  if (!appDoc) {
    throw new ApiError(404, "Owner application not found.");
  }

  const now = new Date();
  const cleanReason = status === "rejected" ? String(rejectionReason || "").trim() : "";

  await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const updatedApp = await ownerApplications.findOneAndUpdate(
      { _id: appDoc._id, status: "pending" },
      {
        $set: {
          status,
          reviewedBy: adminUser.id,
          reviewedAt: now,
          rejectionReason: cleanReason,
          updatedAt: now,
        },
      },
      { returnDocument: "after", ...opts },
    );
    if (!updatedApp) {
      throw new ApiError(409, "This application has already been reviewed.");
    }

    if (isValidObjectId(appDoc.customerId)) {
      const applicant = await users.findOne({ _id: toObjectId(appDoc.customerId) }, opts);
      if (status === "approved") {
        await users.updateOne(
          { _id: toObjectId(appDoc.customerId) },
          {
            $set: {
              role: ROLES.OWNER,
              ownerStatus: OWNER_STATUSES.APPROVED,
              businessName: appDoc.businessName,
              businessDescription: appDoc.businessDescription,
              updatedAt: now,
            },
          },
          opts,
        );
      } else {
        const nextRole =
          applicant?.role === ROLES.OWNER ? ROLES.CUSTOMER : applicant?.role || ROLES.CUSTOMER;
        await users.updateOne(
          { _id: toObjectId(appDoc.customerId) },
          {
            $set: {
              role: nextRole,
              ownerStatus: OWNER_STATUSES.REJECTED,
              updatedAt: now,
            },
          },
          opts,
        );
      }
    }
  });

  if (isValidObjectId(appDoc.customerId)) {
    await createNotification({
      userId: appDoc.customerId,
      title:
        status === "approved"
          ? "Owner application approved!"
          : "Owner application update",
      message:
        status === "approved"
          ? `Congratulations! Your business "${appDoc.businessName}" is approved. You can now create listings.`
          : `Your application for "${appDoc.businessName}" was rejected.${cleanReason ? ` Reason: ${cleanReason}` : ""}`,
      type: status === "approved" ? "success" : "warning",
      link: status === "approved" ? "/dashboard/owner/listings/create" : "/dashboard/become-owner",
    });
  }

  return serializeId({
    ...appDoc,
    status,
    reviewedBy: adminUser.id,
    reviewedAt: now,
    rejectionReason: cleanReason,
  });
}
