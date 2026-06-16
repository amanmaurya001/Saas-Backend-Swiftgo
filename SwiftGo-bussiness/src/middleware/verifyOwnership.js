// verifyOwnership.js
import pool from "../data-source.js";
import { log } from "../utility/winston-log-bussiness.js";

export const verifyBusinessOwnership = async (req, res, next) => {
  try {
    const { businessId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT business_id FROM businesses WHERE business_id=$1 AND customer_id=$2`,
      [businessId, customerId]
    );

    if (!rows.length) {
      log.security('Unauthorized business access attempt', {
        customerId,
        businessId,
        ip: req.ip
      });
      return res.status(403).json({ message: "Unauthorized: Business not owned by you" });
    }

    log.debug('Business ownership verified', { customerId, businessId });
    next();
  } catch (err) {
    log.error('Business ownership verification failed', {
      error: err.message,
      stack: err.stack,
      customerId: req.admin?.customer_id
    });
    res.status(500).json({ message: "Server error" });
  }
};

export const verifyBranchOwnership = async (req, res, next) => {
  try {
    const { branchId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT b.branch_id
       FROM branches b
       JOIN businesses bus ON b.business_id = bus.business_id
       WHERE b.branch_id=$1 AND bus.customer_id=$2`,
      [branchId, customerId]
    );

    if (!rows.length) {
      log.security('Unauthorized branch access attempt', {
        customerId,
        branchId,
        ip: req.ip
      });
      return res.status(403).json({ message: "Unauthorized: Branch not owned by you" });
    }

    log.debug('Branch ownership verified', { customerId, branchId });
    next();
  } catch (err) {
    log.error('Branch ownership verification failed', {
      error: err.message,
      stack: err.stack,
      customerId: req.admin?.customer_id
    });
    res.status(500).json({ message: "Server error" });
  }
};