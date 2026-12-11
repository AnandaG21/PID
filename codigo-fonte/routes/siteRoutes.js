const express = require('express');

const router = express.Router();

// Páginas públicas da Escola de Música.
const paginas = {
  '/': 'main',
  '/about': 'about',
  '/courses': 'courses',
  '/trainers': 'trainers',
  '/pricing': 'pricing',
  '/contact': 'contact'
};

Object.entries(paginas).forEach(([url, view]) => {
  router.get(url, (req, res) => {
    res.render(view, { title: 'SEM — Escola de Música' });
  });
});

router.get('/visita', (req, res) => res.redirect('/contact'));

module.exports = router;
