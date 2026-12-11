const IntegracaoConfig = require('../models/integracaoConfig');
const emailService = require('../services/emailService');
const mercadoPagoService = require('../services/mercadoPagoService');

const integracaoController = {
  index: async (req, res) => {
    try {
      const cfg = await IntegracaoConfig.getMascarada();
      res.render('integracoes/index', {
        title: 'Integrações — E-mail e Mercado Pago',
        cfg
      });
    } catch (err) {
      console.error('Erro ao carregar integrações:', err);
      req.session.error = 'Não foi possível carregar as configurações de integração.';
      res.redirect('/dashboard');
    }
  },

  alternarPermissaoAdmin: async (req, res) => {
    try {
      const permitir = req.body.permitir_admin_integracoes === '1' || req.body.permitir_admin_integracoes === 'true';
      await IntegracaoConfig.salvarPermissaoAdmin(permitir, req.session.usuario.id);
      req.session.success = permitir
        ? 'Página de Integrações habilitada para o Administrador da escola.'
        : 'Página de Integrações desabilitada para o Administrador da escola.';
      return req.session.save(() => res.redirect('/dashboard'));
    } catch (err) {
      console.error('Erro ao alterar permissão de integrações:', err);
      req.session.error = 'Não foi possível atualizar a permissão.';
      return req.session.save(() => res.redirect('/dashboard'));
    }
  },

  salvarEmail: async (req, res) => {
    try {
      const provider = String(req.body.email_provider || 'env').trim();
      const atual = await IntegracaoConfig.carregar(true);

      if (provider === 'smtp') {
        const host = String(req.body.email_host || '').trim();
        const user = String(req.body.email_user || '').trim();
        const pass = String(req.body.email_pass || '').trim() || atual.email_pass;
        if (!host || !user || !pass) {
          req.session.error = 'Para SMTP, informe servidor (host), e-mail de login e senha de app.';
          return req.session.save(() => res.redirect('/integracoes'));
        }
      } else if (provider === 'resend') {
        const key = String(req.body.resend_api_key || '').trim() || atual.resend_api_key;
        if (!key) {
          req.session.error = 'Informe a API Key do Resend.';
          return req.session.save(() => res.redirect('/integracoes'));
        }
      } else if (provider === 'sendgrid') {
        const key = String(req.body.sendgrid_api_key || '').trim() || atual.sendgrid_api_key;
        if (!key) {
          req.session.error = 'Informe a API Key do SendGrid.';
          return req.session.save(() => res.redirect('/integracoes'));
        }
      }

      await IntegracaoConfig.salvarEmail(req.body, req.session.usuario.id);
      req.session.success = 'Configurações de e-mail salvas com sucesso! Use o botão "Testar envio" para validar.';
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao salvar configurações de e-mail:', err);
      req.session.error = err.message || 'Erro ao salvar configurações de e-mail.';
      return req.session.save(() => res.redirect('/integracoes'));
    }
  },

  restaurarEmail: async (req, res) => {
    try {
      await IntegracaoConfig.restaurarEmailPadrao(req.session.usuario.id);
      req.session.success = 'Configuração de e-mail restaurada para o padrão do servidor (.env).';
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao restaurar e-mail:', err);
      req.session.error = 'Não foi possível restaurar a configuração padrão de e-mail.';
      return req.session.save(() => res.redirect('/integracoes'));
    }
  },

  testarEmail: async (req, res) => {
    try {
      const destino = String(req.body.email_teste || req.session.usuario.email || '').trim();
      const modo = await emailService.enviarEmailTeste(destino);
      req.session.success = `E-mail de teste enviado para ${destino} via ${modo.toUpperCase()}! Verifique sua caixa de entrada e spam.`;
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao testar envio de e-mail:', err.message);
      req.session.error = `Falha ao enviar e-mail de teste: ${err.message}`;
      return req.session.save(() => res.redirect('/integracoes'));
    }
  },

  salvarMercadoPago: async (req, res) => {
    try {
      await IntegracaoConfig.salvarMercadoPago(req.body, req.session.usuario.id);
      req.session.success = 'Credenciais do Mercado Pago salvas com sucesso! Clique em "Testar conexão" para conferir a conta.';
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao salvar Mercado Pago:', err);
      req.session.error = err.message || 'Erro ao salvar credenciais do Mercado Pago.';
      return req.session.save(() => res.redirect('/integracoes'));
    }
  },

  restaurarMercadoPago: async (req, res) => {
    try {
      await IntegracaoConfig.restaurarMercadoPagoPadrao(req.session.usuario.id);
      req.session.success = 'Mercado Pago restaurado para o padrão do servidor (.env).';
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao restaurar Mercado Pago:', err);
      req.session.error = 'Não foi possível restaurar as credenciais padrão do Mercado Pago.';
      return req.session.save(() => res.redirect('/integracoes'));
    }
  },

  testarMercadoPago: async (req, res) => {
    try {
      const resultado = await mercadoPagoService.testarConexao();
      if (!resultado.sucesso) {
        req.session.error = `Falha na conexão com o Mercado Pago: ${resultado.erro}`;
      } else {
        const modo = resultado.sandbox ? 'Sandbox (Teste)' : 'Produção';
        req.session.success = `Conexão Mercado Pago OK! Conta: ${resultado.nome}${resultado.email ? ' (' + resultado.email + ')' : ''} — Modo: ${modo}.`;
      }
      return req.session.save(() => res.redirect('/integracoes'));
    } catch (err) {
      console.error('Erro ao testar Mercado Pago:', err);
      req.session.error = 'Erro inesperado ao testar conexão com o Mercado Pago.';
      return req.session.save(() => res.redirect('/integracoes'));
    }
  }
};

module.exports = integracaoController;
