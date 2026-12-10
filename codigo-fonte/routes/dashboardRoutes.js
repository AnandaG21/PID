const express = require('express');
const router = express.Router();
const dashboardController = require('../controllers/dashboardController');
const siteConfigController = require('../controllers/siteConfigController');
const authMiddleware = require('../middleware/authMiddleware');
const uploadSite = require('../middleware/uploadSite');

router.get('/', dashboardController.index);

// Personalização do site (somente admin)
router.get('/site', authMiddleware.apenasAdmin, siteConfigController.edit);
router.post('/site', authMiddleware.apenasAdmin, uploadSite.uploadSiteMiddleware, siteConfigController.save);

module.exports = router;
