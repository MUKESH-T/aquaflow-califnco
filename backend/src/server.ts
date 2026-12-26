import express from "express";
import cors from "cors";
import dotenv from "dotenv";

import catalogRoutes from "./routes/catalogRoutes";
import userRoutes from "./routes/userRoutes";
import cartRoutes from "./routes/cartRoutes";
import orderRoutes from "./routes/orderRoutes";
import adminRoutes from "./routes/adminRoutes";
import { errorHandler, notFoundHandler } from "./middleware/errorMiddleware";

dotenv.config();

const app = express();

app.use(cors());
// Increased limit to support base64 product image uploads to Cloudinary via admin API.
app.use(express.json({ limit: "8mb" }));

app.get("/", (_req, res) => {
  res.json({
    message: "AquaFlow API is running!",
    status: "success",
  });
});

app.get("/health", (_req, res) => {
  res.json({
    status: "healthy",
    service: "AquaFlow Backend",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api", catalogRoutes);
app.use("/api", userRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || "0.0.0.0";

app.listen(PORT, HOST, () => {
  console.log(`AquaFlow API running on http://${HOST}:${PORT}`);
});

export default app;
