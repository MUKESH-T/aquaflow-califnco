
import fs from "fs";
import path from "path";
import cloudinary from "../config/cloudinary";
import { adminDb } from "../config/firebase";

async function uploadAllProductImages() {
  const snapshot = await adminDb.collection("products").get();

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const doc of snapshot.docs) {
    const product = doc.data();
    const imagePath = path.resolve(
      process.cwd(),
      "assets",
      "products",
      `${doc.id}.jpg`
    );

    if (product.imageUrl) {
      skipped++;
      continue;
    }

    if (!fs.existsSync(imagePath)) {
      console.log(`Image missing: ${doc.id}.jpg`);
      skipped++;
      continue;
    }

    try {
      const result = await cloudinary.uploader.upload(imagePath, {
        folder: "aquaflow/products",
        public_id: doc.id,
        overwrite: true,
        resource_type: "image",
      });

      await doc.ref.update({
        imageUrl: result.secure_url,
        imagePublicId: result.public_id,
        updatedAt: new Date(),
      });

      uploaded++;
      console.log(`Uploaded: ${doc.id}`);
    } catch (error) {
      failed++;
      console.error(`Failed: ${doc.id}`, error);
    }
  }

  console.log("\nUpload summary");
  console.log("Uploaded:", uploaded);
  console.log("Skipped:", skipped);
  console.log("Failed:", failed);
}

uploadAllProductImages().catch((error) => {
  console.error(error);
  process.exit(1);
});
