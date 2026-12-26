
import { razorpay } from "../config/razorpay";

async function testRazorpay() {
  try {
    const result = await razorpay.orders.all({
      count: 1,
    });

    console.log("Razorpay connected successfully!");
    console.log("Test mode API is responding.");
    console.log("Orders retrieved:", result.items.length);
  } catch (error: any) {
    console.error("Razorpay connection failed:");
    console.error(error.message);
  }
}

testRazorpay();
