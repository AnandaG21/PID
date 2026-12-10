const multer = require('multer');

const EXTENSOES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/svg+xml': '.svg'
};

function sanitizarSvg(svgTexto) {
  return String(svgTexto || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function validarBufferImagemSite(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimetype === 'image/webp') {
    return buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP';
  }
  if (mimetype === 'image/svg+xml') {
    return /<svg[\s>]/i.test(buffer.toString('utf8'));
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 12 },
  fileFilter: (req, file, cb) => {
    if (EXTENSOES[file.mimetype]) return cb(null, true);
    return cb(new Error('Envie uma imagem JPG, PNG, WebP ou SVG de até 3 MB.'));
  }
});

function uploadSiteMiddleware(req, res, next) {
  upload.any()(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? 'Uma das imagens enviadas ultrapassa o limite de 3 MB.'
      : err.code === 'LIMIT_FILE_COUNT'
        ? 'Limite máximo de 12 imagens por envio excedido.'
        : (err.message || 'Erro ao processar o envio das imagens.');
    if (req.session) req.session.error = msg;
    return res.redirect('/dashboard/site');
  });
}

upload.sanitizarSvg = sanitizarSvg;
upload.validarBufferImagemSite = validarBufferImagemSite;
upload.uploadSiteMiddleware = uploadSiteMiddleware;

module.exports = upload;
