import pool from "../data-source.js";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";

export const downloadBill = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { id } = req.params;

    log.request.started(reqId, req.method, req.path, { billId: id });

    // Get bill data from DB
    const result = await pool.query(
      "SELECT bill_url, order_id FROM billing_pdf_holder WHERE id = $1",
      [id],
    );

    if (result.rows.length === 0) {
      log.warn("Bill not found in database", {
        event: 'bill_not_found',
        reqId,
        billId: id
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration, { 
        billId: id 
      });

      return res.status(404).json({ error: "Bill not found" });
    }

    const { bill_url, order_id } = result.rows[0];

    log.info("Bill record found", {
      event: 'bill_found',
      reqId,
      billId: id,
      orderId: order_id
    });

    // Fetch PDF from Supabase
    const pdfResponse = await fetch(bill_url);

    if (!pdfResponse.ok) {
      log.error("Failed to fetch PDF from storage", {
        event: 'pdf_fetch_failed',
        reqId,
        billId: id,
        orderId: order_id,
        billUrl: bill_url,
        storageStatus: pdfResponse.status
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 500, duration, { 
        billId: id,
        error: 'Storage fetch failed'
      });

      return res
        .status(500)
        .json({ error: "Failed to fetch PDF from storage" });
    }

    const pdfBuffer = await pdfResponse.arrayBuffer();

    log.info("PDF fetched successfully", {
      event: 'pdf_fetched',
      reqId,
      billId: id,
      orderId: order_id,
      sizeBytes: pdfBuffer.byteLength
    });

    // Send PDF response
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="bill-${order_id}.pdf"`,
    );
    res.setHeader("Content-Length", pdfBuffer.byteLength);
    res.send(Buffer.from(pdfBuffer));

    const duration = Date.now() - startTime;
    log.performance('downloadBill', duration, { reqId, billId: id });

    log.info("Bill download completed", {
      event: 'bill_downloaded',
      reqId,
      billId: id,
      orderId: order_id,
      sizeBytes: pdfBuffer.byteLength
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      billId: id,
      orderId: order_id,
      sizeBytes: pdfBuffer.byteLength
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Bill download failed", {
      event: 'bill_download_failed',
      reqId,
      billId: req.params.id,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.status(500).json({ error: err.message });
  }
};
// // controllers/billController.js
// import pool from "../data-source.js";

// export const downloadBill = async (req, res) => {
//   try {
//     const { id } = req.params;

//     // Get bill data from DB
//     const result = await pool.query(
//       "SELECT bill_url, order_id FROM billing_pdf_holder WHERE id = $1",
//       [id],
//     );

//     if (result.rows.length === 0) {
//       return res.status(404).json({ error: "Bill not found" });
//     }

//     const { bill_url, order_id } = result.rows[0];

//     // Fetch PDF from Supabase
//     const pdfResponse = await fetch(bill_url);

//     if (!pdfResponse.ok) {
//       return res
//         .status(500)
//         .json({ error: "Failed to fetch PDF from storage" });
//     }

//     const pdfBuffer = await pdfResponse.arrayBuffer();

//     // Send PDF response
//     // res.setHeader('Content-Type', 'application/pdf');
//     // res.setHeader('Content-Disposition', `attachment; filename="bill-${order_id}.pdf"`);
//     // res.send(Buffer.from(pdfBuffer));
//     res.setHeader("Content-Type", "application/pdf");
//     res.setHeader(
//       "Content-Disposition",
//       `attachment; filename="bill-${order_id}.pdf"`,
//     );
//     res.setHeader("Content-Length", pdfBuffer.byteLength);
//     res.send(Buffer.from(pdfBuffer));
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// };
