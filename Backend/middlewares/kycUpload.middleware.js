const multer = require('multer')

const allowedTypes = new Set([ 'application/pdf', 'image/jpeg', 'image/png' ])
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 3 * 1024 * 1024, files: 2 },
    fileFilter: (req, file, callback) => {
        if (!allowedTypes.has(file.mimetype)) {
            return callback(new Error('Upload a PDF, JPG, or PNG document.'))
        }
        callback(null, true)
    },
}).fields([
    { name: 'license', maxCount: 1 },
    { name: 'identity', maxCount: 1 },
])

// Checks the file really is what its type says (magic bytes), not just its name
const isValidDocument = (file) => {
    if (!file) return false
    const bytes = file.buffer
    if (file.mimetype === 'application/pdf') return bytes.subarray(0, 5).toString() === '%PDF-'
    if (file.mimetype === 'image/jpeg') return bytes[ 0 ] === 0xff && bytes[ 1 ] === 0xd8 && bytes[ 2 ] === 0xff
    if (file.mimetype === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([ 137, 80, 78, 71, 13, 10, 26, 10 ]))
    return false
}

const kycUpload = (req, res, next) => {
    upload(req, res, (error) => {
        if (error) {
            return res.status(400).json({ message: error.message || 'Could not upload KYC documents.' })
        }
        next()
    })
}

kycUpload.isValidDocument = isValidDocument
module.exports = kycUpload
