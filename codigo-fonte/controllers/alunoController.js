const Aluno = require('../models/aluno');
const Usuario = require('../models/usuario');
const Mensalidade = require('../models/mensalidade');
const uploadAlunoFoto = require('../middleware/uploadAlunoFoto');
const db = require('../utils/db');

const CAMPOS_EDICAO_ALUNO = [
  'nome', 'nome_social', 'cpf', 'rg', 'data_nascimento', 'genero', 'nacionalidade',
  'cidade_nascimento', 'estado_nascimento', 'email', 'telefone', 'endereco', 'numero',
  'bairro', 'cidade', 'estado', 'cep', 'ponto_referencia', 'responsavel',
  'parentesco_responsavel', 'cpf_responsavel', 'rg_responsavel', 'telefone_responsavel',
  'email_responsavel', 'contato_recado_responsavel', 'responsavel_2',
  'parentesco_responsavel_2', 'cpf_responsavel_2', 'rg_responsavel_2',
  'telefone_responsavel_2', 'email_responsavel_2', 'contato_recado_responsavel_2',
  'escola_atual', 'escolaridade', 'serie_escolar', 'turno_escolar', 'situacao_escolar',
  'autoriza_acompanhamento_medico', 'autoriza_saida_desacompanhada',
  'autoriza_uso_imagem_voz', 'autoriza_whatsapp_email', 'observacoes'
];

const alunoController = {

  // GET /alunos
  listar: async (req, res) => {
    try {
      const { search, status } = req.query;
      const options = {};
      if (status === 'ativo' || status === 'inativo') options.where = { status };
      if (search) options.search = String(search).trim();
      const alunos = await Aluno.findAll(options);
      res.render('alunos/index', { title: 'Alunos', alunos, search: search || '', statusFiltro: status || '' });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao listar alunos.';
      res.redirect('/dashboard');
    }
  },

  // GET /alunos/:id
  visualizar: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Aluno inválido.';
        return res.redirect('/alunos');
      }
      const aluno = await Aluno.findByPk(id);
      if (!aluno) { req.session.error = 'Aluno não encontrado.'; return res.redirect('/alunos'); }

      const [matriculas] = await db.query(`
        SELECT m.*, t.nome as turma_nome, t.dia_semana, t.horario_inicio, t.horario_fim,
               c.nome as curso_nome, p.nome as professor_nome
        FROM matriculas m
        JOIN turmas t ON m.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        JOIN professores p ON t.professor_id = p.id
        WHERE m.aluno_id = $1
        ORDER BY m.created_at DESC
      `, [aluno.id]);

      const [mensalidades] = await db.query(`
        SELECT ms.*, t.nome as turma_nome
        FROM mensalidades ms
        JOIN matriculas mt ON ms.matricula_id = mt.id
        JOIN turmas t ON mt.turma_id = t.id
        WHERE ms.aluno_id = $1
        ORDER BY ms.vencimento ASC LIMIT 12
      `, [aluno.id]);

      mensalidades.forEach(m => Object.assign(m, Mensalidade.calcularEncargos(m)));

      const [frequencia] = await db.query(`
        SELECT
          COUNT(*) as total_aulas,
          COUNT(*) FILTER (WHERE pr.situacao = 'presente') as presencas,
          COUNT(*) FILTER (WHERE pr.situacao = 'ausente') as faltas
        FROM presencas pr
        WHERE pr.aluno_id = $1
      `, [aluno.id]);

      res.render('alunos/show', { title: aluno.nome, aluno, matriculas, mensalidades, frequencia: frequencia[0] });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar aluno.';
      res.redirect('/alunos');
    }
  },

  // GET /alunos/:id/editar
  editar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Aluno inválido.';
        return res.redirect('/alunos');
      }
      const aluno = await Aluno.findByPk(id);
      if (!aluno) { req.session.error = 'Aluno não encontrado.'; return res.redirect('/alunos'); }
      res.render('alunos/form', { title: 'Editar Aluno', aluno, ra: aluno.ra });
    } catch (err) {
      req.session.error = 'Erro ao carregar formulário.';
      res.redirect('/alunos');
    }
  },

  // PUT /alunos/:id
  atualizar: async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      req.session.error = 'Aluno inválido.';
      return res.redirect('/alunos');
    }
    try {
      const data = {};
      for (const campo of CAMPOS_EDICAO_ALUNO) {
        if (req.body[campo] !== undefined) data[campo] = req.body[campo];
      }
      if (req.file) {
        data.foto_url = uploadAlunoFoto.arquivoParaDataUrl(req.file);
      }
      await Aluno.update(data, { where: { id } });
      req.session.success = 'Aluno atualizado com sucesso!';
      res.redirect('/alunos/' + id);
    } catch (err) {
      console.error(err);
      if (err.code === '23505') {
        req.session.error = 'CPF já cadastrado em outro aluno.';
      } else {
        req.session.error = 'Não foi possível atualizar o aluno. Verifique os dados informados.';
      }
      res.redirect('/alunos/' + id + '/editar');
    }
  },

  // PUT /alunos/:id/status — Toggle ativo/inativo (sincroniza acesso do usuário)
  toggleStatus: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Aluno inválido.';
        return res.redirect('/alunos');
      }
      const aluno = await Aluno.findByPk(id);
      if (!aluno) { req.session.error = 'Aluno não encontrado.'; return res.redirect('/alunos'); }
      const novoStatus = aluno.status === 'ativo' ? 'inativo' : 'ativo';
      await Aluno.update({ status: novoStatus }, { where: { id } });
      if (aluno.usuario_id) {
        await Usuario.update({ ativo: novoStatus === 'ativo' }, { where: { id: aluno.usuario_id } });
      }
      req.session.success = `Aluno ${novoStatus === 'ativo' ? 'ativado' : 'desativado'} com sucesso.`;
      res.redirect('/alunos/' + id);
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao alterar status.';
      res.redirect('/alunos');
    }
  }
};

module.exports = alunoController;
