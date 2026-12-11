const db = require('../utils/db');
const Mensalidade = require('../models/mensalidade');
const Responsavel = require('../models/responsavel');
const Usuario = require('../models/usuario');
const IntegracaoConfig = require('../models/integracaoConfig');

const dashboardController = {

  index: async (req, res, next) => {
    try {
      const perfil = req.session.usuario.perfil;

      // Painel exclusivo do Adm Superior: apenas usuários e controle da tela de Integrações (sem acesso às contas da escola)
      if (perfil === 'super_admin') {
        const [usuarios, cfg] = await Promise.all([
          Usuario.findAll(),
          IntegracaoConfig.carregar(true)
        ]);
        return res.render('dashboard/super_admin', {
          title: 'Painel do Adm Superior',
          usuarios,
          permitirAdminIntegracoes: Boolean(cfg.permitir_admin_integracoes)
        });
      }

      // Dados do administrador da escola
      if (perfil === 'admin') {
        await Mensalidade.atualizarVencidas();
        const [alunosAtivos] = await db.query(`SELECT COUNT(*) as total FROM alunos WHERE status = 'ativo'`);
        const [professoresAtivos] = await db.query(`SELECT COUNT(*) as total FROM professores WHERE status = 'ativo'`);
        const [turmasAtivas] = await db.query(`SELECT COUNT(*) as total FROM turmas WHERE status = 'ativa'`);
        const [cursosAtivos] = await db.query(`SELECT COUNT(*) as total FROM cursos WHERE status = 'ativo'`);
        const [matriculasAtivas] = await db.query(`SELECT COUNT(*) as total FROM matriculas WHERE status = 'ativa'`);

        const anoAtualBR = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 4));
        const resumo = await Mensalidade.resumo({ ano: anoAtualBR });

        // Últimas matrículas
        const [ultimasMatriculas] = await db.query(`
          SELECT m.id, m.numero, m.data_matricula, m.status,
                 a.nome as aluno_nome, t.nome as turma_nome, c.nome as curso_nome
          FROM matriculas m
          JOIN alunos a ON m.aluno_id = a.id
          JOIN turmas t ON m.turma_id = t.id
          JOIN cursos c ON t.curso_id = c.id
          ORDER BY m.created_at DESC LIMIT 5
        `);

        // Mensalidades vencendo em 7 dias
        const [vencendoEm7] = await db.query(`
          SELECT ms.*, a.nome as aluno_nome, t.nome as turma_nome
          FROM mensalidades ms
          JOIN alunos a ON ms.aluno_id = a.id
          JOIN matriculas mt ON ms.matricula_id = mt.id
          JOIN turmas t ON mt.turma_id = t.id
          WHERE ms.status = 'pendente'
            AND ms.vencimento BETWEEN (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
                                  AND ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date + INTERVAL '7 days')
          ORDER BY ms.vencimento
          LIMIT 5
        `);

        return res.render('dashboard/index', {
          title: 'Dashboard — SEM',
          stats: {
            alunos: parseInt(alunosAtivos[0].total),
            professores: parseInt(professoresAtivos[0].total),
            turmas: parseInt(turmasAtivas[0].total),
            cursos: parseInt(cursosAtivos[0].total),
            matriculas: parseInt(matriculasAtivas[0].total),
            receita: parseFloat(resumo.receita_recebida) || 0,
            pendente: parseFloat(resumo.receita_pendente) || 0,
            totalPagas: parseInt(resumo.total_pagas) || 0,
            totalPendentes: parseInt(resumo.total_pendentes) || 0,
            totalVencidas: parseInt(resumo.total_vencidas) || 0,
          },
          ultimasMatriculas,
          vencendoEm7
        });
      }

      // Dashboard do Professor
      if (perfil === 'professor') {
        const professorId = req.session.professor_id;
        const [minhasTurmas] = await db.query(`
          SELECT t.*, c.nome as curso_nome,
                 COUNT(m.id) as total_alunos
          FROM turmas t
          JOIN cursos c ON t.curso_id = c.id
          LEFT JOIN matriculas m ON t.id = m.turma_id AND m.status = 'ativa'
          WHERE t.professor_id = $1 AND t.status = 'ativa'
          GROUP BY t.id, c.nome
          ORDER BY 
            CASE t.dia_semana
              WHEN 'Segunda-feira' THEN 1
              WHEN 'Terça-feira' THEN 2
              WHEN 'Quarta-feira' THEN 3
              WHEN 'Quinta-feira' THEN 4
              WHEN 'Sexta-feira' THEN 5
              WHEN 'Sábado' THEN 6
              WHEN 'Domingo' THEN 7
              ELSE 8
            END,
            CASE t.periodo
              WHEN 'manha' THEN 1
              WHEN 'tarde' THEN 2
              WHEN 'noite' THEN 3
              ELSE 4
            END,
            t.horario_inicio
        `, [professorId]);

        const [ultimosDiarios] = await db.query(`
          SELECT d.*, t.nome as turma_nome
          FROM diario_classe d
          JOIN turmas t ON d.turma_id = t.id
          WHERE d.professor_id = $1
          ORDER BY d.data_aula DESC LIMIT 5
        `, [professorId]);

        return res.render('dashboard/professor', {
          title: 'Meu Painel — SEM',
          minhasTurmas,
          ultimosDiarios
        });
      }

      // Dashboard do Aluno
      if (perfil === 'aluno') {
        await Mensalidade.atualizarVencidas();
        const alunoId = req.session.aluno_id;
        const [minhasMatriculas] = await db.query(`
          SELECT m.*, t.nome as turma_nome, t.dia_semana, t.horario_inicio, t.horario_fim,
                 c.nome as curso_nome, p.nome as professor_nome
          FROM matriculas m
          JOIN turmas t ON m.turma_id = t.id
          JOIN cursos c ON t.curso_id = c.id
          JOIN professores p ON t.professor_id = p.id
          WHERE m.aluno_id = $1 AND m.status = 'ativa'
          ORDER BY c.nome, t.nome
        `, [alunoId]);

        const [mensalidadesPendentes] = await db.query(`
          SELECT ms.*, t.id as turma_id, t.nome as turma_nome,
                 c.id as curso_id, c.nome as curso_nome
          FROM mensalidades ms
          JOIN matriculas mt ON ms.matricula_id = mt.id
          JOIN turmas t ON mt.turma_id = t.id
          JOIN cursos c ON t.curso_id = c.id
          WHERE ms.aluno_id = $1 AND ms.status IN ('pendente','vencido')
          ORDER BY c.nome, t.nome, ms.vencimento, ms.id
        `, [alunoId]);

        mensalidadesPendentes.forEach(m => Object.assign(m, Mensalidade.calcularEncargos(m)));

        // Agrupa mensalidades em aberto por curso
        const gruposCursoMap = new Map();
        for (const m of mensalidadesPendentes) {
          const chave = m.curso_id || m.curso_nome || 'outro';
          if (!gruposCursoMap.has(chave)) {
            gruposCursoMap.set(chave, {
              curso_id: m.curso_id,
              curso_nome: m.curso_nome,
              turmas: [],
              mensalidades: [],
              qtdVencidas: 0,
              qtdPendentes: 0
            });
          }
          const grupo = gruposCursoMap.get(chave);
          if (m.turma_nome && !grupo.turmas.includes(m.turma_nome)) {
            grupo.turmas.push(m.turma_nome);
          }
          grupo.mensalidades.push(m);
          if (m.status === 'vencido') {
            grupo.qtdVencidas += 1;
          } else {
            grupo.qtdPendentes += 1;
          }
        }
        const mensalidadesPorCurso = Array.from(gruposCursoMap.values());

        const [alunoInfo] = await db.query(`SELECT nome, foto_url FROM alunos WHERE id = $1`, [alunoId]);
        const alunoNome = alunoInfo[0]?.nome || req.session.usuario.nome || '';
        const alunoFoto = alunoInfo[0]?.foto_url || null;

        if (req.session && req.session.usuario) {
          req.session.usuarioFoto = alunoFoto;
          if (alunoNome) req.session.usuario.nome = alunoNome;
          const partes = (alunoNome || '').trim().split(' ').filter(Boolean);
          res.locals.usuarioNome = partes.length > 1
            ? partes[0] + ' ' + partes[partes.length - 1]
            : partes[0] || '';
          res.locals.usuarioFoto = alunoFoto;
        }

        return res.render('dashboard/aluno', {
          title: 'Meu Painel — SEM',
          minhasMatriculas,
          mensalidadesPendentes,
          mensalidadesPorCurso,
          alunoNome,
          alunoFoto
        });
      }

      // Painel do responsável: apenas dados dos alunos vinculados à sua conta.
      if (perfil === 'responsavel') {
        await Mensalidade.atualizarVencidas();
        const alunos = await Responsavel.alunosDoUsuario(req.session.usuario.id);
        const [matriculas] = await db.query(`
          SELECT a.nome as aluno_nome, m.*, t.nome as turma_nome, t.dia_semana,
                 t.horario_inicio, c.nome as curso_nome, p.nome as professor_nome
          FROM responsavel_alunos ra
          JOIN alunos a ON a.id = ra.aluno_id
          JOIN matriculas m ON m.aluno_id = a.id AND m.status = 'ativa'
          JOIN turmas t ON t.id = m.turma_id
          JOIN cursos c ON c.id = t.curso_id
          JOIN professores p ON p.id = t.professor_id
          WHERE ra.responsavel_id = $1
          ORDER BY a.nome, t.dia_semana, t.horario_inicio
        `, [req.session.usuario.id]);
        const [mensalidadesPendentes] = await db.query(`
          SELECT a.nome as aluno_nome, ms.*, t.nome as turma_nome
          FROM responsavel_alunos ra
          JOIN alunos a ON a.id = ra.aluno_id
          JOIN mensalidades ms ON ms.aluno_id = a.id
          JOIN matriculas mt ON mt.id = ms.matricula_id
          JOIN turmas t ON t.id = mt.turma_id
          WHERE ra.responsavel_id = $1 AND ms.status IN ('pendente', 'vencido')
          ORDER BY ms.vencimento
          LIMIT 12
        `, [req.session.usuario.id]);

        mensalidadesPendentes.forEach(m => Object.assign(m, Mensalidade.calcularEncargos(m)));

        return res.render('dashboard/responsavel', {
          title: 'Painel do Responsável — SEM',
          alunos,
          matriculas,
          mensalidadesPendentes
        });
      }

      return res.redirect('/');

    } catch (err) {
      console.error('Erro no dashboard:', err);
      next(err);
    }
  }
};

module.exports = dashboardController;
