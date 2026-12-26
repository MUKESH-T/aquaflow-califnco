import cloudinary from "../config/cloudinary";

async function testCloudinary() {
  try {
    const result = await cloudinary.api.ping();

    console.log("Cloudinary connected successfully!");
    console.log("Status:", result.status);
  } catch (error) {
    console.error("Cloudinary connection failed:", error);
    process.exit(1);
  }
}

testCloudinary();