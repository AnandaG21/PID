const multer = require('multer');

const MIME_PERMITIDOS = {
  'image/jpeg': true,
  'image/png': true,
  'image/webp': true,
};

function validarAssinaturaImagem(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return (
      buffer[0] === 0x89 && buffer[1] === 0x50 &&
      buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a &&
      buffer[6] === 0x1a && buffer[7] === 0x0a
    );
  }
  if (mimetype === 'image/webp') {
    return buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
           buffer.slice(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (MIME_PERMITIDOS[file.mimetype]) return cb(null, true);
    return cb(new Error('Envie uma imagem JPG, PNG ou WebP de até 2 MB.'));
  }
});

function arquivoParaDataUrl(file) {
  if (!file || !file.buffer) return null;
  if (!validarAssinaturaImagem(file.buffer, file.mimetype)) {
    throw new Error('O arquivo enviado não é uma imagem JPG, PNG ou WebP válida.');
  }
  return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
}

function uploadFotoMiddleware(redirectFn) {
  const single = upload.single('foto');
  return (req, res, next) => {
    single(req, res, (err) => {
      if (!err) return next();
      const msg = err.code === 'LIMIT_FILE_SIZE'
        ? 'A foto excede o limite de 2 MB.'
        : (err.message || 'Erro no envio da foto.');
      if (req.session) req.session.error = msg;
      const destino = typeof redirectFn === 'function' ? redirectFn(req) : '/dashboard';
      return res.redirect(destino);
    });
  };
}

upload.arquivoParaDataUrl = arquivoParaDataUrl;
upload.uploadFotoMiddleware = uploadFotoMiddleware;
upload.validarAssinaturaImagem = validarAssinaturaImagem;

module.exports = upload;
