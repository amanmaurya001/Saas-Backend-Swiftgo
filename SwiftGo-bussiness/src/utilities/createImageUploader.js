import multer from "multer";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import { fileTypeFromFile } from "file-type";
import cloudinary from "../cloudinary/cloudinary.js";
import { v4 as uuidv4 } from "uuid";
import { log } from "../utility/winston-log-bussiness.js";
import crypto from "crypto";

export const createImageUploader = (folderName) => {
  log.info('Image uploader initialized', { folder: folderName });

  // ------------------------------------------
  // SECURITY: COMPREHENSIVE FILE FILTER
  // ------------------------------------------
  const fileFilter = (req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    
    // Block SVG (XSS risk), GIF (potential exploits)
    const blockedMimes = ['image/svg+xml', 'image/gif', 'application/xml', 'text/html'];
    
    if (blockedMimes.includes(file.mimetype)) {
      log.security('Blocked dangerous file type', { 
        folder: folderName,
        mimetype: file.mimetype,
        originalname: file.originalname,
        ip: req.ip,
        userId: req.admin?.customer_id
      });
      return cb(new Error('File type not allowed for security reasons'), false);
    }
    
    if (!allowedMimes.includes(file.mimetype)) {
      log.security('Invalid file type attempted', { 
        folder: folderName,
        mimetype: file.mimetype,
        originalname: file.originalname,
        ip: req.ip,
        userId: req.admin?.customer_id
      });
      return cb(new Error('Invalid file type. Only JPG, PNG, WEBP allowed'), false);
    }
    
    // Validate filename - basic sanitization check
    const filename = file.originalname;
    const dangerousPatterns = /<script|javascript:|onerror=|onload=/i;
    
    if (dangerousPatterns.test(filename)) {
      log.security('Malicious filename detected', {
        folder: folderName,
        filename,
        ip: req.ip,
        userId: req.admin?.customer_id
      });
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

      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
        log.debug('Upload directory created', { path: uploadPath });
      }

      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const uniqueName = `${uuidv4()}${ext}`;
      
      log.debug('File upload initiated', { 
        folder: folderName,
        filename: uniqueName,
        originalName: file.originalname,
        size: file.size
      });
      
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
    
    upload(req, res, async (err) => {
      // Handle Multer errors
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          log.warn('File size limit exceeded', { 
            folder: folderName,
            uploadId,
            ip: req.ip,
            userId: req.admin?.customer_id
          });
          return res.status(400).json({ message: 'File too large. Max 5MB allowed' });
        }
        
        log.error('Multer error', { 
          folder: folderName,
          uploadId,
          error: err.message,
          code: err.code
        });
        return res.status(400).json({ message: 'Upload error', error: err.message });
      }
      
      if (err) {
        log.error('Upload error', { 
          folder: folderName,
          uploadId,
          error: err.message 
        });
        return res.status(400).json({ message: err.message });
      }

      // No file uploaded
      if (!req.file) {
        log.debug('No file uploaded', { folder: folderName, uploadId });
        return next();
      }

      const localPath = req.file.path;
      const originalSize = req.file.size;

      try {
        // ------------------------------------------
        // SECURITY: VERIFY REAL FILE TYPE (Magic Bytes)
        // ------------------------------------------
        const fileType = await fileTypeFromFile(localPath);
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
        
        // Block SVG and GIF at magic bytes level too
        const blockedTypes = ['image/svg+xml', 'image/gif'];
        
        if (!fileType || blockedTypes.includes(fileType.mime)) {
          fs.unlinkSync(localPath);
          
          log.security('Blocked file type at magic bytes check', {
            folder: folderName,
            uploadId,
            detectedType: fileType?.mime,
            ip: req.ip,
            userId: req.admin?.customer_id
          });
          
          return res.status(400).json({ 
            message: 'File type not allowed for security reasons' 
          });
        }
        
        if (!allowedTypes.includes(fileType.mime)) {
          fs.unlinkSync(localPath);
          
          log.security('File type mismatch detected', { 
            folder: folderName,
            uploadId,
            claimedType: req.file.mimetype,
            actualType: fileType?.mime,
            filename: req.file.filename,
            ip: req.ip,
            userId: req.admin?.customer_id
          });
          
          return res.status(400).json({ 
            message: 'Invalid file. File type verification failed' 
          });
        }

        // ------------------------------------------
        // SECURITY: CHECK IMAGE DIMENSIONS
        // ------------------------------------------
        const metadata = await sharp(localPath).metadata();
        
        if (metadata.width > 10000 || metadata.height > 10000) {
          fs.unlinkSync(localPath);
          
          log.security('Image dimensions too large', { 
            folder: folderName,
            uploadId,
            width: metadata.width,
            height: metadata.height,
            ip: req.ip,
            userId: req.admin?.customer_id
          });
          
          return res.status(400).json({ 
            message: 'Image dimensions too large. Max 10000x10000px' 
          });
        }

        // Minimum dimension check (avoid tiny/suspicious files)
        if (metadata.width < 10 || metadata.height < 10) {
          fs.unlinkSync(localPath);
          
          log.security('Image dimensions too small', {
            folder: folderName,
            uploadId,
            width: metadata.width,
            height: metadata.height,
            ip: req.ip,
            userId: req.admin?.customer_id
          });
          
          return res.status(400).json({
            message: 'Image too small. Minimum 10x10px required'
          });
        }

        log.debug('Image metadata validated', {
          folder: folderName,
          uploadId,
          width: metadata.width,
          height: metadata.height,
          format: metadata.format
        });

        // ------------------------------------------
        // SECURITY: HASH-BASED DUPLICATE DETECTION
        // ------------------------------------------
        const fileHash = await new Promise((resolve, reject) => {
          const hash = crypto.createHash('sha256');
          const stream = fs.createReadStream(localPath);
          
          stream.on('data', (chunk) => hash.update(chunk));
          stream.on('end', () => resolve(hash.digest('hex')));
          stream.on('error', reject);
        });

        log.debug('File hash generated', {
          folder: folderName,
          uploadId,
          hash: fileHash.slice(0, 16) + '...' // Log partial hash
        });

        // Store hash for future duplicate checks (you can add DB check here)
        req.fileHash = fileHash;

        // ------------------------------------------
        // SECURITY: PROCESS & STRIP METADATA
        // ------------------------------------------
        const processedPath = localPath.replace(path.extname(localPath), '_processed.jpg');
        
        await sharp(localPath)
          .resize(2000, 2000, { 
            fit: 'inside', 
            withoutEnlargement: true 
          })
          .withMetadata(false) // Remove EXIF/GPS data
          .jpeg({ quality: 85, progressive: true })
          .toFile(processedPath);

        fs.unlinkSync(localPath);
        
        const processedSize = fs.statSync(processedPath).size;
        const compressionRatio = ((1 - processedSize / originalSize) * 100).toFixed(1);

        log.debug('Image processed', { 
          folder: folderName,
          uploadId,
          originalSize,
          processedSize,
          compressionRatio: `${compressionRatio}%`
        });

        // ------------------------------------------
        // CLOUDINARY UPLOAD WITH RETRY
        // ------------------------------------------
        const cloudinaryStart = Date.now();
        let cloudResult;
        let retryCount = 0;
        const maxRetries = 2;
        
        while (retryCount <= maxRetries) {
          try {
            cloudResult = await cloudinary.uploader.upload(processedPath, {
              folder: `swift-go-images/${folderName}`,
              resource_type: 'image',
              format: 'jpg',
              access_mode: 'public' // Can change to 'authenticated' for signed URLs
            });
            break;
          } catch (cloudErr) {
            retryCount++;
            
            if (retryCount > maxRetries) {
              throw cloudErr;
            }
            
            log.warn('Cloudinary upload failed, retrying', {
              folder: folderName,
              uploadId,
              attempt: retryCount,
              error: cloudErr.message
            });
            
            await new Promise(resolve => setTimeout(resolve, 1000 * retryCount)); // Exponential backoff
          }
        }

        const cloudinaryDuration = Date.now() - cloudinaryStart;

        log.info('Image uploaded to Cloudinary', { 
          folder: folderName,
          uploadId,
          public_id: cloudResult.public_id,
          url: cloudResult.secure_url,
          cloudinaryDuration,
          retries: retryCount,
          userId: req.admin?.customer_id
        });

        req.cloudinaryImage = {
          url: cloudResult.secure_url,
          public_id: cloudResult.public_id,
          hash: fileHash // Include hash for duplicate tracking
        };

        // ------------------------------------------
        // CLEANUP: DELETE PROCESSED FILE
        // ------------------------------------------
        try {
          fs.unlinkSync(processedPath);
          log.debug('Local file cleaned up', { uploadId, path: processedPath });
        } catch (delErr) {
          log.warn('Failed to delete local file', { 
            uploadId,
            error: delErr.message,
            path: processedPath 
          });
        }

        const totalDuration = Date.now() - startTime;
        
        log.performance('imageUpload', totalDuration, {
          folder: folderName,
          uploadId,
          originalSize,
          processedSize,
          cloudinaryDuration
        });

        next();

      } catch (error) {
        // Cleanup on error
        try {
          if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
          const processedPath = localPath.replace(path.extname(localPath), '_processed.jpg');
          if (fs.existsSync(processedPath)) fs.unlinkSync(processedPath);
        } catch (e) {
          log.debug('Cleanup failed for local file', { error: e.message });
        }

        const duration = Date.now() - startTime;

        log.error('Image upload failed', { 
          folder: folderName,
          uploadId,
          error: error.message,
          stack: error.stack,
          durationMs: duration,
          userId: req.admin?.customer_id
        });
        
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
// import sharp from "sharp";
// import { fileTypeFromFile } from "file-type";
// import cloudinary from "../cloudinary/cloudinary.js";
// import { v4 as uuidv4 } from "uuid";
// import { log } from "../utility/winston-log-bussiness.js";

// export const createImageUploader = (folderName) => {
//   log.info('Image uploader initialized', { folder: folderName });

//   // ------------------------------------------
//   // SECURITY: FILE FILTER
//   // ------------------------------------------
//   const fileFilter = (req, file, cb) => {
//     const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    
//     if (!allowedMimes.includes(file.mimetype)) {
//       log.security('Invalid file type attempted', { 
//         mimetype: file.mimetype,
//         originalname: file.originalname,
//         ip: req.ip 
//       });
//       return cb(new Error('Invalid file type. Only JPG, PNG, WEBP allowed'), false);
//     }
    
//     cb(null, true);
//   };

//   // ------------------------------------------
//   // SECURITY: SIZE LIMIT (5MB)
//   // ------------------------------------------
//   const storage = multer.diskStorage({
//     destination: (req, file, cb) => {
//       const uploadPath = path.join("images/swift-go-images", folderName);

//       if (!fs.existsSync(uploadPath)) {
//         fs.mkdirSync(uploadPath, { recursive: true });
//       }

//       cb(null, uploadPath);
//     },
//     filename: (req, file, cb) => {
//       // SECURITY: Use UUID instead of predictable timestamp
//       const ext = path.extname(file.originalname).toLowerCase();
//       const uniqueName = `${uuidv4()}${ext}`;
      
//       log.debug('File upload initiated', { filename: uniqueName });
//       cb(null, uniqueName);
//     },
//   });

//   const upload = multer({ 
//     storage,
//     fileFilter,
//     limits: {
//       fileSize: 5 * 1024 * 1024, // 5MB max
//       files: 1
//     }
//   }).single("image");

//   // ------------------------------------------
//   // MAIN MIDDLEWARE: VALIDATION + CLOUDINARY
//   // ------------------------------------------
//   return (req, res, next) => {
//     const startTime = Date.now();
    
//     upload(req, res, async (err) => {
//       // Handle Multer errors
//       if (err instanceof multer.MulterError) {
//         if (err.code === 'LIMIT_FILE_SIZE') {
//           log.warn('File size limit exceeded', { ip: req.ip });
//           return res.status(400).json({ message: 'File too large. Max 5MB allowed' });
//         }
//         log.error('Multer error', { error: err.message });
//         return res.status(400).json({ message: 'Upload error', error: err.message });
//       }
      
//       if (err) {
//         log.error('Upload error', { error: err.message });
//         return res.status(400).json({ message: err.message });
//       }

//       // No file uploaded
//       if (!req.file) {
//         log.debug('No file uploaded');
//         return next();
//       }

//       const localPath = req.file.path;

//       try {
//         // ------------------------------------------
//         // SECURITY: VERIFY REAL FILE TYPE (Magic Bytes)
//         // ------------------------------------------
//         const fileType = await fileTypeFromFile(localPath);
//         const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
        
//         if (!fileType || !allowedTypes.includes(fileType.mime)) {
//           fs.unlinkSync(localPath); // Delete malicious file
//           log.security('File type mismatch detected', { 
//             claimed: req.file.mimetype,
//             actual: fileType?.mime,
//             ip: req.ip 
//           });
//           return res.status(400).json({ 
//             message: 'Invalid file. File type verification failed' 
//           });
//         }

//         // ------------------------------------------
//         // SECURITY: CHECK IMAGE DIMENSIONS
//         // ------------------------------------------
//         const metadata = await sharp(localPath).metadata();
        
//         if (metadata.width > 10000 || metadata.height > 10000) {
//           fs.unlinkSync(localPath);
//           log.security('Image dimensions too large', { 
//             width: metadata.width,
//             height: metadata.height,
//             ip: req.ip 
//           });
//           return res.status(400).json({ 
//             message: 'Image dimensions too large. Max 10000x10000px' 
//           });
//         }

//         // ------------------------------------------
//         // SECURITY: PROCESS & STRIP METADATA
//         // ------------------------------------------
//         const processedPath = localPath.replace(path.extname(localPath), '_processed.jpg');
        
//         await sharp(localPath)
//           .resize(2000, 2000, { 
//             fit: 'inside', 
//             withoutEnlargement: true 
//           })
//           .withMetadata(false) // Remove EXIF/GPS data
//           .jpeg({ quality: 85, progressive: true })
//           .toFile(processedPath);

//         // Delete original, use processed
//         fs.unlinkSync(localPath);
        
//         log.debug('Image processed', { 
//           originalSize: req.file.size,
//           processedPath 
//         });

//         // ------------------------------------------
//         // CLOUDINARY UPLOAD
//         // ------------------------------------------
//         const cloudResult = await cloudinary.uploader.upload(processedPath, {
//           folder: `swift-go-images/${folderName}`,
//           resource_type: 'image',
//           format: 'jpg'
//         });

//         log.info('Image uploaded to Cloudinary', { 
//           public_id: cloudResult.public_id,
//           duration: Date.now() - startTime 
//         });

//         req.cloudinaryImage = {
//           url: cloudResult.secure_url,
//           public_id: cloudResult.public_id,
//         };

//         // ------------------------------------------
//         // CLEANUP: DELETE PROCESSED FILE
//         // ------------------------------------------
//         try {
//           fs.unlinkSync(processedPath);
//           log.debug('Local file cleaned up', { path: processedPath });
//         } catch (delErr) {
//           log.warn('Failed to delete local file', { error: delErr.message });
//         }

//         next();

//       } catch (error) {
//         // Cleanup on error
//         try {
//           if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
//         } catch (e) {}

//         log.error('Image upload failed', { 
//           error: error.message,
//           stack: error.stack 
//         });
        
//         return res.status(500).json({ 
//           message: 'Image processing failed', 
//           error: error.message 
//         });
//       }
//     });
//   };
// };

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
