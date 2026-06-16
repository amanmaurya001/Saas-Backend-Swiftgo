// ===================================
// CONTROLLER: GET PAYMENT DATA (SIMPLE)
// ===================================
import PendingOrder from "../models/mod-pending-orders.js"

export const getPaymentSDKData = async (req, res) => {
  console.debug("[getPaymentSDKData] Incoming request:", req.body);

  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }

    const pendingOrder = await PendingOrder.findOne({ orderId });

    if (!pendingOrder) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // ============================
    // 🔥 CHECK: rawPaymentResponse missing or error
    // ============================
    if (!pendingOrder.rawPaymentResponse || pendingOrder.rawPaymentResponse.error) {
      console.debug("[getPaymentSDKData] Payment error/pending:", orderId);
      
      return res.status(400).json({
        success: false,
        message: "Something went wrong. Please try again.",
        shouldRetry: true
      });
    }

    // ============================
    // ✅ SUCCESS - Return payment data
    // ============================
    const paymentData = {
      razorpayOrderId: pendingOrder.rawPaymentResponse.razorpayOrderId,
      amount: pendingOrder.rawPaymentResponse.amount,
      currency: pendingOrder.rawPaymentResponse.currency,
      orderId: pendingOrder.orderId,
    };

    console.debug("[getPaymentSDKData] Success:", orderId);

    return res.status(200).json({
      success: true,
      payment: paymentData,
    });

  } catch (err) {
    console.error("[getPaymentSDKData] Error:", err.message);

    return res.status(500).json({
      success: false,
      message: "Something went wrong. Please try again.",
      shouldRetry: true
    });
  }
};




// import PendingOrder from "../models/mod-pending-orders.js";

// export const getPaymentSDKData = async (req, res) => {
//   console.debug("[getPaymentSDKData] Incoming request body:", req.body);

//   try {
//     const { orderId } = req.body;

//     if (!orderId) {
//       console.debug("[getPaymentSDKData] Missing orderId");
//       return res.status(400).json({
//         success: false,
//         message: "Order ID is required",
//       });
//     }

//     console.debug("[getPaymentSDKData] Fetching PendingOrder for orderId:", orderId);

//     const pendingOrder = await PendingOrder.findOne({ orderId });

//     if (!pendingOrder) {
//       console.debug("[getPaymentSDKData] Order not found:", orderId);
//       return res.status(404).json({
//         success: false,
//         message: "Order not found",
//       });
//     }

//     console.debug(
//       "[getPaymentSDKData] PendingOrder found. rawPaymentResponse exists:",
//       !!pendingOrder.rawPaymentResponse
//     );

//     if (!pendingOrder.rawPaymentResponse) {
//       console.debug("[getPaymentSDKData] rawPaymentResponse missing for orderId:", orderId);
//       return res.status(400).json({
//         success: false,
//         message: "Payment data not available",
//       });
//     }

//     // Extract only what's needed for Razorpay SDK
//     const paymentData = {
//       razorpayOrderId: pendingOrder.rawPaymentResponse.razorpayOrderId,
//       amount: pendingOrder.rawPaymentResponse.amount,
//       currency: pendingOrder.rawPaymentResponse.currency,
//       orderId: pendingOrder.orderId,
//     };

//     console.debug("[getPaymentSDKData] Returning payment SDK data:", {
//       orderId: paymentData.orderId,
//       razorpayOrderId: paymentData.razorpayOrderId,
//       amount: paymentData.amount,
//       currency: paymentData.currency,
//     });

//     return res.status(200).json({
//       success: true,
//       payment: paymentData,
//     });
//   } catch (err) {
//     console.error("[getPaymentSDKData] Exception occurred:", {
//       message: err.message,
//       stack: err.stack,
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Server error",
//       error: err.message,
//     });
//   }
// };
