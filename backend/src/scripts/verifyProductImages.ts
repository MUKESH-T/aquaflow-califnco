
import { adminDb } from "../config/firebase";

async function verifyProductImages() {
  const snapshot = await adminDb.collection("products").get();

  const missing: string[] = [];

  snapshot.forEach((doc) => {
    const product = doc.data();

    if (!product.imageUrl || !product.imageUrl.startsWith("https://")) {
      missing.push(doc.id);
    }
  });

  console.log("Total products:", snapshot.size);
  console.log("Products with images:", snapshot.size - missing.length);
  console.log("Missing images:", missing.length);

  if (missing.length > 0) {
    console.log("Products needing images:", missing);
  } else {
    console.log("All product images verified!");
  }
}

verifyProductImages().catch(console.error);
