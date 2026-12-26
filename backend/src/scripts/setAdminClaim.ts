import { adminAuth, adminDb } from "../config/firebase";
import { FieldValue } from "firebase-admin/firestore";

/**
 * Grants the Firebase Auth `admin: true` custom claim to an existing user.
 * Usage: npm run set:admin -- admin@example.com
 */
async function setAdminClaim() {
  const email = process.argv[2]?.trim().toLowerCase();

  if (!email) {
    console.error("Usage: npm run set:admin -- <existing-user-email>");
    process.exit(1);
  }

  const userRecord = await adminAuth.getUserByEmail(email);
  const existingClaims = userRecord.customClaims || {};

  await adminAuth.setCustomUserClaims(userRecord.uid, {
    ...existingClaims,
    admin: true,
  });

  const userRef = adminDb.collection("users").doc(userRecord.uid);
  const snap = await userRef.get();
  if (snap.exists) {
    await userRef.update({
      role: "admin",
      dealerStatus: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    await userRef.set({
      uid: userRecord.uid,
      name: userRecord.displayName || "AquaFlow Admin",
      email: userRecord.email || email,
      phone: userRecord.phoneNumber || "",
      role: "admin",
      dealerStatus: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  console.log(`Admin claim granted to ${email} (uid: ${userRecord.uid}).`);
  console.log("Ask the user to sign out and sign back in to refresh their ID token.");
}

setAdminClaim()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Failed to set admin claim:", error);
    process.exit(1);
  });
