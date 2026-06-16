import puppeteer from "puppeteer";
import { createClient } from "@supabase/supabase-js";
import QRCode from "qrcode"; // ✅ ADD
import Order from "../models/mod-orders.js";
import pool from "../data-source.js";
import { billQueue } from "./../queue/bill-to-pdf.js";
import { v4 as uuidv4 } from "uuid";
import { addBillNotificationJob } from "../queue/bill-notification.js";
import crypto from "crypto";

/* ================= SUPABASE CLIENT ================= */
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);


function decryptField(value) {
  if (!value) return null;
  try {
    const algorithm = "aes-256-cbc";
    const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, "hex");
    const iv  = Buffer.from(process.env.PHONE_ENCRYPTION_IV, "hex");
    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    let decrypted = decipher.update(value, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch {
    return null;
  }
}

/* ================= QUEUE WORKER ================= */
billQueue.process(async (job) => {
  const { orderId } = job.data;
  const billUrl = await generateBill(orderId);
  return { orderId, billUrl };
});

billQueue.on("completed", (job, result) => {
  // console.log('✅ Bill generated:', result.billUrl);
});

billQueue.on("failed", (job, err) => {
  // console.error('❌ Bill failed:', err.message);
});

// console.log('🚀 Bill PDF worker started');

/* ================= MAIN FUNCTION ================= */
async function generateBill(orderId) {
  try {
    // Step 1: Branch GST check
    const orderCheck = await Order.findOne(
      { orderId },
      { "branch.gstNumber": 1 },
    );

    if (!orderCheck) throw new Error("Order not found");

    const hasGST =
      orderCheck.branch?.gstNumber && orderCheck.branch.gstNumber.trim() !== "";

    // Step 2: Conditional fetch
    let order;
    if (hasGST) {
      order = await Order.findOne({ orderId });
    } else {
      order = await Order.findOne(
        { orderId },
        {
          "billingDetails.foodTax": 0,
          "billingDetails.foodTaxRate": 0,
        },
      );
    }

    // ✅ Step 2.5: Generate QR Code Image (Base64)
    let qrCodeDataURL = "";
    if (order.qrCode) {
      try {
        qrCodeDataURL = await QRCode.toDataURL(order.qrCode, {
          width: 400,
          margin: 1,
          color: {
            dark: "#000000",
            light: "#FFFFFF",
          },
        });
      } catch (qrErr) {
        console.error("QR generation failed:", qrErr.message);
      }
    }


    
// ✅ Mongoose document ko plain object mein convert karo
order = order.toObject();

// Ab decrypt karo — ab reassignment kaam karega
if (order.orderServeType === "delivery") {
  if (order.deliveryDetails?.customerName)
    order.deliveryDetails.customerName = decryptField(order.deliveryDetails.customerName);
  if (order.deliveryDetails?.deliveryAddress)
    order.deliveryDetails.deliveryAddress = decryptField(order.deliveryDetails.deliveryAddress);
  if (order.deliveryDetails?.landmark)
    order.deliveryDetails.landmark = decryptField(order.deliveryDetails.landmark);
  if (order.customerPhone)
    order.customerPhone = decryptField(order.customerPhone);
}

    // Step 3: HTML generate
    const html = hasGST
      ? generateHTMLWithGST(order, qrCodeDataURL)
      : generateHTMLWithoutGST(order, qrCodeDataURL);

    /* ===== PDF GENERATION - A4 SIZE ===== */
    const browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
      ],
    });

    const page = await browser.newPage();

    await page.emulateMediaType("print");

    await page.setContent(html, {
      waitUntil: "networkidle0",
      timeout: 30000,
    });

    await page.evaluateHandle("document.fonts.ready");

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
    });

    await browser.close();

    /* ===== SUPABASE STORAGE UPLOAD ===== */
    const filePath = `Bills-pdfs/${orderId}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from("swift-Go")
      .upload(filePath, pdfBuffer, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) throw uploadError;

    /* ===== SIGNED URL ===== */
    const { data: signedData, error: signedError } = await supabase.storage
      .from("swift-Go")
      .createSignedUrl(filePath, 60 * 60 * 24 * 365);

    if (signedError) throw signedError;

    const billUrl = signedData.signedUrl;

    /* ===== SAVE URL IN DB ===== */
    const billId = uuidv4();

    await pool.query(
      "INSERT INTO billing_pdf_holder (id, order_id, branch_id, bill_url) VALUES ($1, $2, $3, $4)",
      [billId, order.orderId, order.branch.branchId, billUrl],
    );

//     /* ===== WHATSAPP NOTIFICATION ===== */
//     if (order.orderNotificationMethod === "whatsapp" && order.customerPhone) {
//       try {
//       await addBillNotificationJob(
//   {
//     orderId: order.orderId,
//     billId: billId,
//     customerPhone: order.customerPhone,
//     serveType: order.orderServeType,
//     branchName: order.branch.branchName
//   },
//   {
//     delay: 5000  // 5 seconds delay (milliseconds me)
//   }
// );
//       } catch (err) {
//         // Silent fail
//       }
//     }

    return billUrl;
  } catch (err) {
    console.error("❌ Error:", err.message);
    throw err;
  }
}

/* ================= HTML WITH GST ================= */
function generateHTMLWithGST(order, qrCodeDataURL) {
  const cgst = order.billingDetails.foodTax / 2;
  const sgst = order.billingDetails.foodTax / 2;
  const cgstRate = order.billingDetails.foodTaxRate / 2;

  const itemsHTML = order.items
    .map(
      (item) => `
    <div style="display: grid; grid-template-columns: 5fr 1fr 1fr 1fr; margin-bottom: 2.5mm; line-height: 1.4;">
      <span style="text-align: left; font-size: 16px;">${item.productName}</span>
      <span style="text-align: right; padding-right: 3mm; font-size: 16px;">${item.price}</span>
      <span style="text-align: center; font-size: 16px;">${item.quantity}</span>
      <span style="text-align: right; font-size: 16px;">${item.totalPrice}</span>
    </div>
  `,
    )
    .join("");

  // ✅ Base64 QR Code Image
  const qrCodeHTML = qrCodeDataURL
    ? `<img src="${qrCodeDataURL}" style="max-width: 100%; max-height: 100%;" />`
    : '<p style="font-size: 14px; color: #666;">QR Not Available</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bill with GST</title>
</head>
<body style="margin: 0; padding: 20px; font-family: 'Courier New', Courier, monospace; -webkit-print-color-adjust: exact; print-color-adjust: exact; background-color: #f5f5f5; color: #000;">
  <div style="display: flex; justify-content: center; align-items: center;">
    <div style="width: 190mm; background-color: #fff; padding: 10mm; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);">
      
      <!-- Header -->
      <div style="text-align: center; margin-bottom: 6mm;">
        <h1 style="font-size: 30px; font-weight: bold; margin: 0 0 4mm 0; text-transform: uppercase; letter-spacing: 1.5px;">${order.branch.branchName}</h1>
        <p style="font-size: 16px; margin: 2mm 0; line-height: 1.5;">${order.branch.address}</p>
        <p style="margin-top: 10px; font-size: 15px; font-weight: bold;">GST: ${order.branch.gstNumber}</p>
        <p style="margin-top: 10px; font-size: 15px; font-weight: bold;">FSSAI: ${order.branch.fssaiLicenseNo || "N/A"}</p>
      </div>

      <!-- Date & Time -->
      <div style="display: flex; justify-content: space-between;">
        <span style="font-size: 15px; font-weight: bold;">${new Date(order.date).toLocaleDateString("en-IN")}</span>
        <span style="font-size: 15px; font-weight: bold;">${order.time}</span>
      </div>
      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
      
      <!-- Token Number -->
      <div style="text-align: center; font-size: 45px; font-weight: bold; margin: 4mm 0;">${order.serveNo}</div>

      <!-- QR Code -->
      <div style="width: 100%; height: 45mm; margin-bottom: 6mm; display: flex; align-items: center; justify-content: center;">
        <div style="width: 30%; border: 1px solid black; height: 100%; display: flex; align-items: center; justify-content: center;">
          ${qrCodeHTML}
        </div>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>

      <!-- Order Details -->
      <div style="display: flex; flex-direction: column; margin-bottom: 2mm;">
        <span style="font-size: 17px; text-align: center; font-weight: bold;">Order ID:</span>
        <span style="font-size: 18px; text-align: center;">${order.orderId}</span>
      </div>
      <div style="display: flex; flex-direction: column; margin-bottom: 2mm;">
        <span style="font-size: 17px; text-align: center; font-weight: bold;">Invoice No:</span>
        <span style="font-size: 18px; text-align: center;">${order.invoiceNo}</span>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>

      <!-- Items Section -->
      <div style="margin-bottom: 4mm;">
        <div style="display: grid; grid-template-columns: 5fr 1fr 1fr 1fr; font-weight: bold; margin-bottom: 3mm;">
          <span style="text-align: left; font-size: 16px;">Item</span>
          <span style="text-align: right; padding-right: 3mm; font-size: 16px;">Price</span>
          <span style="text-align: center; font-size: 16px;">Qty</span>
          <span style="text-align: right; font-size: 16px;">Total</span>
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
        
        <div>
          ${itemsHTML}
        </div>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>

      <!-- Billing Summary -->
      <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
        <span style="font-weight: 600; width: 70%; font-size: 15px;">Sub Total:</span>
        <span style="font-size: 15px; font-weight: bold;">₹${order.billingDetails.subtotal.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
        <span style="font-weight: 600; width: 70%; font-size: 15px;">CGST (${cgstRate}%):</span>
        <span style="font-size: 15px; font-weight: bold;">₹${cgst.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
        <span style="font-weight: 600; width: 70%; font-size: 15px;">SGST (${cgstRate}%):</span>
        <span style="font-size: 15px; font-weight: bold;">₹${sgst.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
        <span style="font-weight: 600; width: 70%; font-size: 15px;">Tax on Food (${order.billingDetails.foodTaxRate}%):</span>
        <span style="font-size: 15px; font-weight: bold;">₹${order.billingDetails.foodTax.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 2mm; margin-top: 2mm; padding-top: 2mm; border-top: 1px solid #ccc;">
        <span style="font-weight: 600; width: 70%; font-size: 15px;">Payable (Food with Tax):</span>
        <span style="font-size: 15px; font-weight: bold;">₹${order.billingDetails.total.toFixed(2)}</span>
      </div>

      <div style="border-top: 2px solid #000; margin: 4mm 0;"></div>

      <!-- Grand Total -->
      <div style="display: flex; justify-content: space-between; font-weight: bold; padding: 3mm 0; margin-bottom: 3mm;">
        <span style="text-transform: uppercase; letter-spacing: 1px; font-size: 20px;">GRAND TOTAL:</span>
        <span style="font-size: 20px; font-weight: bold;">₹${order.billingDetails.total.toFixed(2)}</span>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>


      ${order.orderServeType === "delivery" ? `
      <!-- Delivery Details -->
      <div style="margin-bottom: 4mm;">
        <p style="font-size: 17px; font-weight: bold; text-align: center; margin-bottom: 3mm; text-transform: uppercase; letter-spacing: 1px;">🛵 Delivery Details</p>
        ${order.deliveryDetails?.customerName ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Name:</span>
          <span style="font-size: 15px;">${order.deliveryDetails.customerName}</span>
        </div>` : ''}
        ${order.customerPhone ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Phone:</span>
          <span style="font-size: 15px;">${order.customerPhone}</span>
        </div>` : ''}
        ${order.deliveryDetails?.deliveryAddress ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Address:</span>
          <span style="font-size: 15px; text-align: right; width: 60%;">${order.deliveryDetails.deliveryAddress}</span>
        </div>` : ''}
        ${order.deliveryDetails?.landmark ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Landmark:</span>
          <span style="font-size: 15px;">${order.deliveryDetails.landmark}</span>
        </div>` : ''}
      </div>
      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
      ` : ''}


      <!-- Footer -->
      <div style="text-align: center; margin-top: 4mm;">
        <p style="font-size: 20px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px;">Thank You! Visit Again</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/* ================= HTML WITHOUT GST ================= */
function generateHTMLWithoutGST(order, qrCodeDataURL) {
  const itemsHTML = order.items
    .map(
      (item) => `
    <div style="display: grid; grid-template-columns: 5fr 1fr 1fr 1fr; margin-bottom: 2.5mm; line-height: 1.4;">
      <span style="text-align: left; font-size: 16px;">${item.productName}</span>
      <span style="text-align: right; padding-right: 3mm; font-size: 16px;">${item.price}</span>
      <span style="text-align: center; font-size: 16px;">${item.quantity}</span>
      <span style="text-align: right; font-size: 16px;">${item.totalPrice}</span>
    </div>
  `,
    )
    .join("");

  // ✅ Base64 QR Code Image
  const qrCodeHTML = qrCodeDataURL
    ? `<img src="${qrCodeDataURL}" style="max-width: 100%; max-height: 100%;" />`
    : '<p style="font-size: 14px; color: #666;">QR Not Available</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bill without GST</title>
</head>
<body style="margin: 0; padding: 20px; font-family: 'Courier New', Courier, monospace; -webkit-print-color-adjust: exact; print-color-adjust: exact; background-color: #f5f5f5; color: #000;">
  <div style="display: flex; justify-content: center; align-items: center;">
    <div style="width: 190mm; background-color: #fff; padding: 10mm; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);">
      
      <!-- Header -->
      <div style="text-align: center; margin-bottom: 6mm;">
        <h1 style="font-size: 30px; font-weight: bold; margin: 0 0 4mm 0; text-transform: uppercase; letter-spacing: 1.5px;">${order.branch.branchName}</h1>
        <p style="font-size: 16px; margin: 2mm 0; line-height: 1.5;">${order.branch.address}</p>
        <p style="margin-top: 10px; font-size: 15px; font-weight: bold;">FSSAI: ${order.branch.fssaiLicenseNo || "N/A"}</p>
      </div>

      <!-- Date & Time -->
      <div style="display: flex; justify-content: space-between;">
        <span style="font-size: 15px; font-weight: bold;">${new Date(order.date).toLocaleDateString("en-IN")}</span>
        <span style="font-size: 15px; font-weight: bold;">${order.time}</span>
      </div>
      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
      
      <!-- Token Number -->
      <div style="text-align: center; font-size: 45px; font-weight: bold; margin: 4mm 0;">${order.serveNo}</div>

      <!-- QR Code -->
      <div style="width: 100%; height: 45mm; margin-bottom: 6mm; display: flex; align-items: center; justify-content: center;">
        <div style="width: 30%; border: 1px solid black; height: 100%; display: flex; align-items: center; justify-content: center;">
          ${qrCodeHTML}
        </div>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>

      <!-- Order Details -->
      <div style="display: flex; flex-direction: column; margin-bottom: 2mm;">
        <span style="font-size: 17px; text-align: center; font-weight: bold;">Order ID:</span>
        <span style="font-size: 18px; text-align: center;">${order.orderId}</span>
      </div>
      <div style="display: flex; flex-direction: column; margin-bottom: 2mm;">
        <span style="font-size: 17px; text-align: center; font-weight: bold;">Invoice No:</span>
        <span style="font-size: 18px; text-align: center;">${order.invoiceNo}</span>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>

      <!-- Items Section -->
      <div style="margin-bottom: 4mm;">
        <div style="display: grid; grid-template-columns: 5fr 1fr 1fr 1fr; font-weight: bold; margin-bottom: 3mm;">
          <span style="text-align: left; font-size: 16px;">Item</span>
          <span style="text-align: right; padding-right: 3mm; font-size: 16px;">Price</span>
          <span style="text-align: center; font-size: 16px;">Qty</span>
          <span style="text-align: right; font-size: 16px;">Total</span>
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
        
        <div>
          ${itemsHTML}
        </div>
      </div>

      <div style="border-top: 2px solid #000; margin: 4mm 0;"></div>

      <!-- Grand Total -->
      <div style="display: flex; justify-content: space-between; font-weight: bold; padding: 3mm 0; margin-bottom: 3mm;">
        <span style="text-transform: uppercase; letter-spacing: 1px; font-size: 20px;">GRAND TOTAL:</span>
        <span style="font-size: 20px; font-weight: bold;">₹${order.billingDetails.total.toFixed(2)}</span>
      </div>

      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>



      ${order.orderServeType === "delivery" ? `
      <!-- Delivery Details -->
      <div style="margin-bottom: 4mm;">
        <p style="font-size: 17px; font-weight: bold; text-align: center; margin-bottom: 3mm; text-transform: uppercase; letter-spacing: 1px;">🛵 Delivery Details</p>
        ${order.deliveryDetails?.customerName ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Name:</span>
          <span style="font-size: 15px;">${order.deliveryDetails.customerName}</span>
        </div>` : ''}
        ${order.customerPhone ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Phone:</span>
          <span style="font-size: 15px;">${order.customerPhone}</span>
        </div>` : ''}
        ${order.deliveryDetails?.deliveryAddress ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Address:</span>
          <span style="font-size: 15px; text-align: right; width: 60%;">${order.deliveryDetails.deliveryAddress}</span>
        </div>` : ''}
        ${order.deliveryDetails?.landmark ? `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2mm;">
          <span style="font-size: 15px; font-weight: bold;">Landmark:</span>
          <span style="font-size: 15px;">${order.deliveryDetails.landmark}</span>
        </div>` : ''}
      </div>
      <div style="border-top: 1px dashed #000; margin: 4mm 0;"></div>
      ` : ''}




      <!-- Footer -->
      <div style="text-align: center; margin-top: 4mm;">
        <p style="font-size: 20px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.5px;">Thank You! Visit Again</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}
// local 