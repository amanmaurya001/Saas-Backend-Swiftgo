import dotenv from "dotenv";
import { addPendingToConfirmJob } from "./queue/pending-to-confirm-queue.js";

dotenv.config();

async function pushToQueue() {
  for (let i = 1; i <= 70; i++) {
    const seq = String(i + 500).padStart(3, "0");
    const orderId = `ORD-K3F7N8QW2X5RDLP9-${seq}`;
    const razorpayPaymentId = `pay_SGnSiJeqhEWq${seq}`;

    await addPendingToConfirmJob(
      {
        pendingOrderId: orderId,
        transactionId: razorpayPaymentId,
        secretKey: process.env.CONFIRM_ONLINE_ORDER_Q,
      },
      razorpayPaymentId
    );

    console.log(`✅ [${seq}] Pushed → ${orderId}`);
  }

  console.log("\n🔥 All 70 jobs pushed!");
  process.exit(0);
}

pushToQueue().catch(console.error);