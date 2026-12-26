import { adminDb } from "../config/firebase";

async function listProducts() {
  try {
    const snapshot = await adminDb.collection("products").get();

    console.log(`Total products: ${snapshot.size}\n`);

    snapshot.forEach((doc) => {
      const product = doc.data();

      console.log({
        id: doc.id,
        name: product.name,
        category: product.categoryId,
        imageUrl: product.imageUrl,
      });
    });
  } catch (error) {
    console.error("Failed to list products:", error);
    process.exit(1);
  }
}

listProducts();