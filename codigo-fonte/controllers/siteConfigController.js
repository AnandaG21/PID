const SiteConfig = require('../models/siteConfig');
const uploadSite = require('../middleware/uploadSite');

const FILE_FIELD_MAP = {
  logo: 'logo_url',
  logo_sistema: 'logo_sistema_url',
  hero_img: 'hero_img',
  sobre_img: 'sobre_img',
  curso1_img: 'curso1_img',
  curso2_img: 'curso2_img',
  curso3_img: 'curso3_img',
  prof1_img: 'prof1_img',
  prof2_img: 'prof2_img',
  prof3_img: 'prof3_img',
};

const CAMPOS_URL_EXTERNA = new Set([
  'facebook_url', 'instagram_url', 'linkedin_url',
  'prof1_facebook', 'prof1_instagram', 'prof1_linkedin',
  'prof2_facebook', 'prof2_instagram', 'prof2_linkedin',
  'prof3_facebook', 'prof3_instagram', 'prof3_linkedin',
]);

function sanitizarUrlExterna(valor) {
  const limpo = String(valor || '').trim();
  if (!limpo) return '';
  if (/^https?:\/\//i.test(limpo)) return limpo;
  return '';
}

const siteConfigController = {

  edit: async (req, res, next) => {
    try {
      const config = await SiteConfig.getAll();
      res.render('dashboard/site-config', {
        title: 'Personalizar Site — SEM',
        config
      });
    } catch (err) {
      next(err);
    }
  },

  save: async (req, res, next) => {
    try {
      const updates = {};

      for (const chave of Object.keys(SiteConfig.DEFAULTS)) {
        if (req.body[chave] !== undefined) {
          const valorLimpo = String(req.body[chave]).trim();
          updates[chave] = CAMPOS_URL_EXTERNA.has(chave)
            ? sanitizarUrlExterna(valorLimpo)
            : valorLimpo;
        }
      }

      if (Array.isArray(req.files)) {
        for (const file of req.files) {
          const targetKey = FILE_FIELD_MAP[file.fieldname];
          if (!targetKey) continue;
          if (!uploadSite.validarBufferImagemSite(file.buffer, file.mimetype)) {
            req.session.error = 'Um dos arquivos enviados não é uma imagem válida.';
            return res.redirect('/dashboard/site');
          }
          if (file.mimetype === 'image/svg+xml') {
            const svgLimpo = uploadSite.sanitizarSvg(file.buffer.toString('utf8'));
            updates[targetKey] = `data:image/svg+xml;base64,${Buffer.from(svgLimpo, 'utf8').toString('base64')}`;
          } else {
            updates[targetKey] = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
          }
        }
      }

      await SiteConfig.setMany(updates);

      req.session.success = 'Configurações do site atualizadas com sucesso!';
      res.redirect('/dashboard/site');
    } catch (err) {
      next(err);
    }
  }
};

module.exports = siteConfigController;
