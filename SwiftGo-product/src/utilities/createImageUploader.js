import multer from "multer";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import { fileTypeFromFile } from "file-type";
import cloudinary from "../cloudinary/cloudinary.js";
import { v4 as uuidv4 } from "uuid";

export const createImageUploader = (folderName) => {
  console.log("🟦 [INIT] Image uploader created for folder:", folderName);

  // ------------------------------------------
  // SECURITY: COMPREHENSIVE FILE FILTER
  // ------------------------------------------
  const fileFilter = (req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    
    // Block SVG (XSS risk), GIF (potential exploits)
    const blockedMimes = ['image/svg+xml', 'image/gif', 'application/xml', 'text/html'];
    
    if (blockedMimes.includes(file.mimetype)) {
      console.log("🚫 [SECURITY] Blocked dangerous file type:", file.mimetype);
      return cb(new Error('File type not allowed for security reasons'), false);
    }
    
    if (!allowedMimes.includes(file.mimetype)) {
      console.log("❌ [SECURITY] Invalid file type:", file.mimetype);
      return cb(new Error('Invalid file type. Only JPG, PNG, WEBP allowed'), false);
    }
    
    // Validate filename - basic sanitization check
    const filename = file.originalname;
    const dangerousPatterns = /<script|javascript:|onerror=|onload=/i;
    
    if (dangerousPatterns.test(filename)) {
      console.log("🚫 [SECURITY] Malicious filename detected:", filename);
      return cb(new Error('Invalid filename'), false);
    }
    
    cb(null, true);
  };

  // ------------------------------------------
  // STORAGE CONFIGURATION
  // ------------------------------------------
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const uploadPath = path.join("images/swift-go-images", folderName);

      console.log("📁 [LOCAL DEST] Saving to:", uploadPath);

      if (!fs.existsSync(uploadPath)) {
        console.log("📂 [LOCAL DEST] Creating missing folder:", uploadPath);
        fs.mkdirSync(uploadPath, { recursive: true });
      }

      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const uniqueName = `${uuidv4()}${ext}`;
      
      console.log("📝 [LOCAL FILE] Generated filename:", uniqueName);
      cb(null, uniqueName);
    },
  });

  const upload = multer({ 
    storage,
    fileFilter,
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB max
      files: 1,
      fields: 10 // Limit form fields to prevent DoS
    }
  }).single("image");

  // ------------------------------------------
  // MAIN MIDDLEWARE: VALIDATION + CLOUDINARY
  // ------------------------------------------
  return (req, res, next) => {
    const startTime = Date.now();
    const uploadId = uuidv4().slice(0, 8);
    
    console.log(`\n==================== UPLOAD START (${folderName}) [${uploadId}] ====================`);
    
    upload(req, res, async (err) => {
      // Handle Multer errors
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          console.log("⚠️ [MULTER] File size limit exceeded");
          return res.status(400).json({ message: 'File too large. Max 5MB allowed' });
        }
        
        console.log("❌ [MULTER ERROR]:", err.message);
        return res.status(400).json({ message: 'Upload error', error: err.message });
      }
      
      if (err) {
        console.log("❌ [UPLOAD ERROR]:", err.message);
        return res.status(400).json({ message: err.message });
      }

      // No file uploaded
      if (!req.file) {
        console.log("⚠️ [NO FILE] No image uploaded.");
        return next();
      }

      const localPath = req.file.path;
      const originalSize = req.file.size;
      
      console.log("📍 [LOCAL PATH]:", localPath);
      console.log("📦 [ORIGINAL SIZE]:", (originalSize / 1024).toFixed(2), "KB");

      try {
        // ------------------------------------------
        // SECURITY: VERIFY REAL FILE TYPE (Magic Bytes)
        // ------------------------------------------
        console.log("🔍 [SECURITY] Verifying file type...");
        const fileType = await fileTypeFromFile(localPath);
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
        
        // Block SVG and GIF at magic bytes level too
        const blockedTypes = ['image/svg+xml', 'image/gif'];
        
        if (!fileType || blockedTypes.includes(fileType.mime)) {
          fs.unlinkSync(localPath);
          console.log("🚫 [SECURITY] Blocked file type:", fileType?.mime);
          
          return res.status(400).json({ 
            message: 'File type not allowed for security reasons' 
          });
        }
        
        if (!allowedTypes.includes(fileType.mime)) {
          fs.unlinkSync(localPath);
          console.log("❌ [SECURITY] File type mismatch - Claimed:", req.file.mimetype, "Actual:", fileType.mime);
          
          return res.status(400).json({ 
            message: 'Invalid file. File type verification failed' 
          });
        }

        console.log("✅ [SECURITY] File type verified:", fileType.mime);

        // ------------------------------------------
        // SECURITY: CHECK IMAGE DIMENSIONS
        // ------------------------------------------
        console.log("📐 [SECURITY] Checking image dimensions...");
        const metadata = await sharp(localPath).metadata();
        
        if (metadata.width > 10000 || metadata.height > 10000) {
          fs.unlinkSync(localPath);
          console.log("🚫 [SECURITY] Image dimensions too large:", metadata.width, "x", metadata.height);
          
          return res.status(400).json({ 
            message: 'Image dimensions too large. Max 10000x10000px' 
          });
        }

        // Minimum dimension check (avoid tiny/suspicious files)
        if (metadata.width < 10 || metadata.height < 10) {
          fs.unlinkSync(localPath);
          console.log("🚫 [SECURITY] Image dimensions too small:", metadata.width, "x", metadata.height);
          
          return res.status(400).json({
            message: 'Image too small. Minimum 10x10px required'
          });
        }

        console.log("✅ [SECURITY] Dimensions OK:", metadata.width, "x", metadata.height);

        // ------------------------------------------
        // SECURITY: PROCESS & STRIP METADATA
        // ------------------------------------------
        console.log("🔧 [PROCESSING] Stripping metadata and optimizing...");
        const processedPath = localPath.replace(path.extname(localPath), '_processed.webp');
        
        await sharp(localPath)
          .resize(2000, 2000, { 
            fit: 'inside', 
            withoutEnlargement: true 
          })
          .withMetadata(false) // Remove EXIF/GPS data
          .webp({ quality: 85 })
          .toFile(processedPath);

        // Delete original, use processed
        fs.unlinkSync(localPath);
        
        const processedSize = fs.statSync(processedPath).size;
        console.log("✅ [PROCESSED] Size reduced:", (originalSize / 1024).toFixed(2), "KB →", (processedSize / 1024).toFixed(2), "KB");

        // ------------------------------------------
        // CLOUDINARY UPLOAD
        // ------------------------------------------
        console.log("☁️ [CLOUDINARY] Uploading to:", `swift-go-images/${folderName}`);

        const cloudResult = await cloudinary.uploader.upload(processedPath, {
          folder: `swift-go-images/${folderName}`,
          resource_type: 'image',
          format: 'webp'
        });

        console.log("✅ [CLOUDINARY SUCCESS]:", {
          url: cloudResult.secure_url,
          public_id: cloudResult.public_id,
          duration: Date.now() - startTime + "ms"
        });

        req.cloudinaryImage = {
          url: cloudResult.secure_url,
          public_id: cloudResult.public_id,
        };

        // ------------------------------------------
        // CLEANUP: DELETE PROCESSED FILE
        // ------------------------------------------
        try {
          fs.unlinkSync(processedPath);
          console.log("🗑️ [CLEANUP] Deleted processed file:", processedPath);
        } catch (delErr) {
          console.log("⚠️ [CLEANUP] Failed to delete processed file:", delErr.message);
        }

        console.log(`==================== UPLOAD FINISH [${uploadId}] ====================\n`);
        next();

      } catch (error) {
        // Cleanup on error
        try {
          if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
          const processedPath = localPath.replace(path.extname(localPath), '_processed.webp');
          if (fs.existsSync(processedPath)) fs.unlinkSync(processedPath);
        } catch (e) {}

        console.log("❌ [ERROR] Image upload failed:", error.message);
        
        return res.status(500).json({ 
          message: 'Image processing failed', 
          error: error.message 
        });
      }
    });
  };
};







// import multer from "multer";
// import path from "path";
// import fs from "fs";
// import cloudinary from "../cloudinary/cloudinary.js";

// export const createImageUploader = (folderName) => {
//   console.log("🟦 [INIT] Image uploader created for folder:", folderName);

//   // ------------------------------------------
//   // LOCAL TEMP STORAGE
//   // ------------------------------------------
//   const storage = multer.diskStorage({
//     destination: (req, file, cb) => {
//       const uploadPath = path.join("images/swift-go-images", folderName);

//       console.log("📁 [LOCAL DEST] Saving to:", uploadPath);

//       if (!fs.existsSync(uploadPath)) {
//         console.log("📂 [LOCAL DEST] Creating missing folder:", uploadPath);
//         fs.mkdirSync(uploadPath, { recursive: true });
//       }

//       cb(null, uploadPath);
//     },
//     filename: (req, file, cb) => {
//       const uniqueName =
//         Date.now() + "-" + Math.round(Math.random() * 1e9) + path.extname(file.originalname);

//       console.log("📝 [LOCAL FILE] Generated filename:", uniqueName);
//       cb(null, uniqueName);
//     },
//   });

//   const upload = multer({ storage }).single("image");

//   // ------------------------------------------
//   // MAIN MIDDLEWARE: CLOUDINARY + DELETE LOCAL
//   // ------------------------------------------
//   return (req, res, next) => {
//     console.log(`\n==================== UPLOAD START (${folderName}) ====================`);

//     upload(req, res, async (err) => {
//       if (err) {
//         console.log("❌ [MULTER ERROR]:", err);
//         return res.status(500).json({ message: "Upload error", err });
//       }

//       // No file sent
//       if (!req.file) {
//         console.log("⚠️ [NO FILE] No image uploaded.");
//         return next();
//       }

//       const localPath = req.file.path;
//       console.log("📍 [LOCAL PATH]:", localPath);

//       try {
//         // CLOUDINARY UPLOAD START
//         console.log("☁️ [CLOUDINARY] Uploading to:", `swift-go-images/${folderName}`);

//         const cloudResult = await cloudinary.uploader.upload(localPath, {
//           folder: `swift-go-images/${folderName}`,
//         });

//         console.log("✅ [CLOUDINARY SUCCESS]:", {
//           url: cloudResult.secure_url,
//           public_id: cloudResult.public_id,
//         });

//         // Save Cloudinary info for controller
//         req.cloudinaryImage = {
//           url: cloudResult.secure_url,
//           public_id: cloudResult.public_id,
//         };

//         // DELETE LOCAL FILE
//         try {
//           fs.unlinkSync(localPath);
//           console.log("🗑️ [LOCAL DELETE] Deleted local file:", localPath);
//         } catch (delErr) {
//           console.log("⚠️ [DELETE ERROR] Could not delete local file:", delErr);
//         }

//         console.log("==================== UPLOAD FINISH ====================\n");
//         next();
//       } catch (error) {
//         console.log("❌ [CLOUDINARY ERROR]:", error);
//         return res.status(500).json({ message: "Cloudinary upload failed", error });
//       }
//     });
//   };
// };
