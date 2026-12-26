import {
  initializeApp,
  cert,
  getApps,
} from "firebase-admin/app";

import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import dotenv from "dotenv";

import path from "path";

dotenv.config();

const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

if (!serviceAccountPath) {
  throw new Error("Firebase service account path missing");
}

const serviceAccount = require(
  path.resolve(process.cwd(), serviceAccountPath)
);

const existingApps = getApps();
const adminApp =
  existingApps.length > 0 && existingApps[0]
    ? existingApps[0]
    : initializeApp({
        credential: cert(serviceAccount),
      });

export const adminDb = getFirestore(adminApp);
export const adminAuth = getAuth(adminApp);